// Master database for the SaaS: user accounts, credit balances and usage.
// Shared by the gateway (accounts, admin) and every per-user bot process
// (credit checks and charges), so it uses WAL + a busy timeout for safe
// multi-process access.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';

let db = null;

export function openMasterDb(dbPath) {
  if (db) return db;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      credit_usd REAL NOT NULL DEFAULT 0,
      used_usd REAL NOT NULL DEFAULT 0,
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );
    CREATE TABLE IF NOT EXISTS credit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      by_user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS usage_daily (
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      kind TEXT NOT NULL,
      calls INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date, kind)
    );
  `);
  return db;
}

function requireDb() {
  if (!db) throw new Error('Master DB is not open');
  return db;
}

// For modules that keep their own tables in the master DB (billing.js).
export function getMasterDb() {
  return requireDb();
}

// ── Passwords (scrypt, no extra dependency) ─────────────────────────────

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

// ── Users ───────────────────────────────────────────────────────────────

export function publicUser(row) {
  if (!row) return null;
  const balance = Math.max(0, row.credit_usd - row.used_usd);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    credit: round(row.credit_usd),
    used: round(row.used_usd),
    balance: round(balance),
    disabled: Boolean(row.disabled),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at
  };
}

const round = (n) => Math.round(Number(n || 0) * 10000) / 10000;

export function getUserById(id) {
  return requireDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function getUserByEmail(email) {
  return requireDb().prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
}

export function createUser({ email, name, password, role = 'user', credit = 0 }) {
  const info = requireDb()
    .prepare('INSERT INTO users (email, name, password_hash, role, credit_usd) VALUES (?, ?, ?, ?, ?)')
    .run(String(email).trim().toLowerCase(), String(name || '').trim().slice(0, 60), hashPassword(password), role, credit);
  if (credit) {
    requireDb()
      .prepare('INSERT INTO credit_log (user_id, amount, note) VALUES (?, ?, ?)')
      .run(info.lastInsertRowid, credit, role === 'superadmin' ? 'Initial credit' : 'Free signup credit');
  }
  return getUserById(info.lastInsertRowid);
}

export function setUserPassword(id, password) {
  requireDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
}

export function setUserRole(id, role) {
  requireDb().prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
}

export function touchLogin(id) {
  requireDb().prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(id);
}

export function listUsers() {
  return requireDb().prepare('SELECT * FROM users ORDER BY id').all();
}

export function setUserDisabled(id, disabled) {
  requireDb().prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, id);
}

// Positive amount adds credit, negative removes it.
export function addCredit(userId, amount, note = '', byUserId = null) {
  const d = requireDb();
  d.transaction(() => {
    d.prepare('UPDATE users SET credit_usd = credit_usd + ? WHERE id = ?').run(amount, userId);
    d.prepare('INSERT INTO credit_log (user_id, amount, note, by_user_id) VALUES (?, ?, ?, ?)').run(
      userId,
      amount,
      String(note || '').slice(0, 200),
      byUserId
    );
  })();
  return getUserById(userId);
}

export function getCreditLog(userId, limit = 50) {
  return requireDb()
    .prepare('SELECT amount, note, created_at AS createdAt FROM credit_log WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit);
}

// ── Usage (called from the per-user bot process) ──────────────────────

export function getBalance(userId) {
  const row = requireDb().prepare('SELECT credit_usd, used_usd, disabled FROM users WHERE id = ?').get(userId);
  if (!row || row.disabled) return 0;
  return row.credit_usd - row.used_usd;
}

export function chargeUsage(userId, cost, kind = 'chat') {
  if (!(cost > 0)) return;
  const d = requireDb();
  const date = new Date().toISOString().slice(0, 10);
  d.transaction(() => {
    d.prepare('UPDATE users SET used_usd = used_usd + ? WHERE id = ?').run(cost, userId);
    d.prepare(`
      INSERT INTO usage_daily (user_id, date, kind, calls, cost_usd) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(user_id, date, kind) DO UPDATE SET calls = calls + 1, cost_usd = cost_usd + excluded.cost_usd
    `).run(userId, date, kind, cost);
  })();
}

export function getUsage(userId, days = 30) {
  return requireDb()
    .prepare(
      `SELECT date, kind, calls, cost_usd AS cost FROM usage_daily
       WHERE user_id = ? AND date >= date('now', ?) ORDER BY date DESC, kind`
    )
    .all(userId, `-${days} days`);
}

export function closeMasterDb() {
  db?.close();
  db = null;
}
