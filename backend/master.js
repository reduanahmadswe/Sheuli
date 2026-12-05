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
  migrateMasterDb(db);
  return db;
}

// Additive only: new columns get defaults, so existing accounts keep working
// (every existing account becomes a personal account with no Google link).
function addColumn(d, table, column, definition) {
  const has = d.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!has) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return !has;
}

function migrateMasterDb(d) {
  addColumn(d, 'users', 'account_type', "TEXT NOT NULL DEFAULT 'personal'");
  addColumn(d, 'users', 'google_id', 'TEXT');
  addColumn(d, 'users', 'google_email', 'TEXT');
  addColumn(d, 'users', 'avatar_url', 'TEXT');
  // Login security (security.js). Raising session_version logs out every
  // device of that account.
  addColumn(d, 'users', 'session_version', 'INTEGER NOT NULL DEFAULT 0');
  // Accounts that existed before email checks are trusted as they are.
  if (addColumn(d, 'users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0')) {
    d.exec('UPDATE users SET email_verified = 1');
  }
  addColumn(d, 'users', 'email_key', 'TEXT');
  addColumn(d, 'users', 'signup_ip', 'TEXT');
  addColumn(d, 'users', 'signup_device', 'TEXT');
  addColumn(d, 'users', 'signup_fp', 'TEXT');
  addColumn(d, 'users', 'type_changed_at', 'TEXT');
  // 'legacy' (before the trial guard), 'pending' (waits for email check),
  // 'granted', 'blocked' or 'none' (super admins).
  addColumn(d, 'users', 'trial_status', "TEXT NOT NULL DEFAULT 'legacy'");
  addColumn(d, 'users', 'trial_reason', 'TEXT');
  addColumn(d, 'users', 'trial_at', 'TEXT');
  d.exec(`
    CREATE INDEX IF NOT EXISTS users_email_key ON users (email_key);
    CREATE INDEX IF NOT EXISTS users_signup_ip ON users (signup_ip);
    CREATE INDEX IF NOT EXISTS users_signup_device ON users (signup_device);

    -- Password reset and email check links. Only a hash of the token is kept.
    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS auth_tokens_user ON auth_tokens (user_id, kind);

    -- Sign ups, logins and failed logins with the network and device they came from.
    CREATE TABLE IF NOT EXISTS auth_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      email TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT '',
      device_alt TEXT NOT NULL DEFAULT '',
      fp TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS auth_events_user ON auth_events (user_id, id);
    CREATE INDEX IF NOT EXISTS auth_events_device ON auth_events (device);
    CREATE INDEX IF NOT EXISTS auth_events_ip ON auth_events (ip);

    -- Everything a super admin changes, for the owner to look back on.
    CREATE TABLE IF NOT EXISTS admin_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      admin_email TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_user_id INTEGER,
      target_email TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS admin_actions_target ON admin_actions (target_user_id);

    -- Problems the server noticed (a bot that keeps crashing…).
    CREATE TABLE IF NOT EXISTS admin_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      user_id INTEGER,
      delivered TEXT NOT NULL DEFAULT '',
      seen INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  d.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_google_id ON users (google_id) WHERE google_id IS NOT NULL;

    -- One business per owner today; business_members lets staff join later
    -- without changing this table.
    CREATE TABLE IF NOT EXISTS businesses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      working_days TEXT NOT NULL DEFAULT '["Sat","Sun","Mon","Tue","Wed","Thu"]',
      open_time TEXT NOT NULL DEFAULT '09:00',
      close_time TEXT NOT NULL DEFAULT '18:00',
      timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
      logo_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS business_members (
      business_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (business_id, user_id)
    );

    -- Google Calendar access per user. Tokens are encrypted (secrets.js).
    CREATE TABLE IF NOT EXISTS google_calendar (
      user_id INTEGER PRIMARY KEY,
      google_email TEXT NOT NULL DEFAULT '',
      access_token TEXT,
      refresh_token TEXT,
      expires_at INTEGER NOT NULL DEFAULT 0,
      scope TEXT NOT NULL DEFAULT '',
      calendars TEXT NOT NULL DEFAULT '["primary"]',
      connected_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_sync_at TEXT,
      last_error TEXT
    );

    -- Google Sheets access (business accounts): kept apart from Calendar so
    -- either can be connected or removed alone. Tokens are encrypted.
    CREATE TABLE IF NOT EXISTS google_sheets (
      user_id INTEGER PRIMARY KEY,
      google_email TEXT NOT NULL DEFAULT '',
      access_token TEXT,
      refresh_token TEXT,
      expires_at INTEGER NOT NULL DEFAULT 0,
      scope TEXT NOT NULL DEFAULT '',
      connected_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Facebook Pages (and the Instagram account linked to each) connected
    -- through Meta. A page belongs to one user. The page token is encrypted.
    CREATE TABLE IF NOT EXISTS meta_pages (
      page_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      page_name TEXT NOT NULL DEFAULT '',
      ig_id TEXT,
      ig_username TEXT NOT NULL DEFAULT '',
      page_token TEXT NOT NULL,
      connected_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS meta_pages_user ON meta_pages (user_id);
    CREATE INDEX IF NOT EXISTS meta_pages_ig ON meta_pages (ig_id);

    -- Gmail access (business accounts), apart from the others for the same reason.
    CREATE TABLE IF NOT EXISTS google_gmail (
      user_id INTEGER PRIMARY KEY,
      google_email TEXT NOT NULL DEFAULT '',
      access_token TEXT,
      refresh_token TEXT,
      expires_at INTEGER NOT NULL DEFAULT 0,
      scope TEXT NOT NULL DEFAULT '',
      connected_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  addColumn(d, 'businesses', 'currency', "TEXT NOT NULL DEFAULT 'BDT'");
  addColumn(d, 'businesses', 'slug', "TEXT NOT NULL DEFAULT ''");
  d.exec("CREATE UNIQUE INDEX IF NOT EXISTS businesses_slug ON businesses (slug) WHERE slug != ''");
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
    accountType: row.account_type === 'business' ? 'business' : 'personal',
    avatarUrl: row.avatar_url || '',
    google: row.google_id ? { email: row.google_email || row.email } : null,
    hasPassword: Boolean(row.password_hash),
    credit: round(row.credit_usd),
    used: round(row.used_usd),
    balance: round(balance),
    disabled: Boolean(row.disabled),
    emailVerified: row.email_verified === undefined ? true : Boolean(row.email_verified),
    trialStatus: row.trial_status || 'legacy',
    trialReason: row.trial_reason || null,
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

export const ACCOUNT_TYPES = ['personal', 'business'];

// `password` may be empty for Google-only accounts: they get no password hash,
// so password login is impossible until they set one.
// Gmail ignores dots and "+tags", so a.b+1@gmail.com is ab@gmail.com: one
// person, one free trial.
const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
export function emailKey(email) {
  const [local = '', domain = ''] = String(email || '').trim().toLowerCase().split('@');
  let name = local.split('+')[0];
  let host = domain;
  if (GMAIL_DOMAINS.has(host)) {
    name = name.replace(/\./g, '');
    host = 'gmail.com';
  }
  return `${name}@${host}`;
}

export function createUser({
  email,
  name,
  password,
  role = 'user',
  credit = 0,
  accountType = 'personal',
  google = null,
  emailVerified = Boolean(google),
  trialStatus = 'legacy',
  signup = null
}) {
  const type = ACCOUNT_TYPES.includes(accountType) ? accountType : 'personal';
  const info = requireDb()
    .prepare(
      `INSERT INTO users (email, name, password_hash, role, credit_usd, account_type, google_id, google_email, avatar_url,
         email_key, email_verified, trial_status, trial_at, signup_ip, signup_device, signup_fp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      String(email).trim().toLowerCase(),
      String(name || '').trim().slice(0, 60),
      password ? hashPassword(password) : '',
      role,
      credit,
      type,
      google?.id || null,
      google?.email || null,
      google?.picture || null,
      emailKey(email),
      emailVerified ? 1 : 0,
      trialStatus,
      credit && trialStatus === 'granted' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
      signup?.ip || null,
      signup?.device || null,
      signup?.fp || null
    );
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

// ── Google sign-in link ─────────────────────────────────────────────────

export function getUserByGoogleId(googleId) {
  if (!googleId) return null;
  return requireDb().prepare('SELECT * FROM users WHERE google_id = ?').get(String(googleId));
}

export function linkGoogle(userId, { id, email, picture }) {
  requireDb()
    .prepare('UPDATE users SET google_id = ?, google_email = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?')
    .run(String(id), email || null, picture || null, userId);
  return getUserById(userId);
}

export function unlinkGoogle(userId) {
  requireDb().prepare('UPDATE users SET google_id = NULL, google_email = NULL WHERE id = ?').run(userId);
  return getUserById(userId);
}

export function setAccountType(userId, accountType) {
  if (!ACCOUNT_TYPES.includes(accountType)) throw new Error('Unknown account type');
  requireDb()
    .prepare("UPDATE users SET type_changed_at = datetime('now'), account_type = ? WHERE id = ? AND account_type != ?")
    .run(accountType, userId, accountType);
  return getUserById(userId);
}

// ── Business profile ────────────────────────────────────────────────────

const BUSINESS_FIELDS = [
  'name', 'category', 'description', 'website', 'email', 'phone', 'address',
  'working_days', 'open_time', 'close_time', 'timezone', 'logo_url', 'currency', 'slug'
];

export function getBusiness(ownerUserId) {
  const row = requireDb().prepare('SELECT * FROM businesses WHERE owner_user_id = ?').get(ownerUserId);
  if (!row) return null;
  let days = [];
  try {
    days = JSON.parse(row.working_days);
  } catch {
    days = [];
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    website: row.website,
    email: row.email,
    phone: row.phone,
    address: row.address,
    workingDays: Array.isArray(days) ? days : [],
    openTime: row.open_time,
    closeTime: row.close_time,
    timezone: row.timezone,
    logoUrl: row.logo_url,
    currency: row.currency || 'BDT',
    slug: row.slug || '',
    updatedAt: row.updated_at
  };
}

export const BUSINESS_MEMBER_ROLES = ['admin', 'agent', 'viewer'];
export function getBusinessMembership(userId) {
  const d = requireDb();
  const row = d.prepare(`SELECT b.owner_user_id AS ownerUserId, bm.role, u.email, u.name
    FROM business_members bm JOIN businesses b ON b.id = bm.business_id JOIN users u ON u.id = bm.user_id
    WHERE bm.user_id = ?`).get(userId);
  if (row) return row;
  const owner = d.prepare('SELECT owner_user_id AS ownerUserId FROM businesses WHERE owner_user_id = ?').get(userId);
  return owner ? { ownerUserId: userId, role: 'owner' } : null;
}
export function listBusinessMembers(ownerUserId) {
  const d = requireDb();
  const business = d.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').get(ownerUserId);
  if (!business) return [];
  return d.prepare(`SELECT u.id, u.email, u.name, bm.role, bm.created_at AS addedAt FROM business_members bm
    JOIN users u ON u.id = bm.user_id WHERE bm.business_id = ? AND u.id != ? ORDER BY bm.created_at`)
    .all(business.id, ownerUserId);
}
export function addBusinessMember(ownerUserId, email, role) {
  if (!BUSINESS_MEMBER_ROLES.includes(role)) return { error: 'Choose admin, agent or viewer.' };
  const d = requireDb();
  const business = d.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').get(ownerUserId);
  const user = getUserByEmail(email);
  if (!business) return { error: 'Set up your business profile first.' };
  if (!user || user.disabled || user.role === 'superadmin') return { error: 'Use an active Sheuli account email.' };
  if (user.id === ownerUserId) return { error: 'The business owner already has full access.' };
  if (d.prepare('SELECT 1 FROM business_members WHERE user_id = ?').get(user.id)) return { error: 'This account already belongs to a business team.' };
  d.prepare('INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, ?)').run(business.id, user.id, role);
  return { member: { id: user.id, email: user.email, name: user.name, role } };
}
export function removeBusinessMember(ownerUserId, memberId) {
  const d = requireDb();
  const result = d.prepare(`DELETE FROM business_members WHERE user_id = ? AND business_id =
    (SELECT id FROM businesses WHERE owner_user_id = ?)` ).run(memberId, ownerUserId);
  return result.changes > 0;
}

// `value` is already validated (business.js#validateBusiness).
// The owner of a public chat page address, if that account may still use it.
export function getBusinessOwnerBySlug(slug) {
  if (!slug) return null;
  const row = requireDb()
    .prepare("SELECT u.id FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE b.slug = ? AND u.account_type = 'business' AND u.disabled = 0")
    .get(slug);
  return row?.id || null;
}

export function slugTaken(slug, userId) {
  return Boolean(slug && requireDb().prepare('SELECT 1 FROM businesses WHERE slug = ? AND owner_user_id != ?').get(slug, userId));
}

export function deleteBusiness(userId) {
  const d = requireDb();
  d.transaction(() => {
    d.prepare('DELETE FROM business_members WHERE business_id IN (SELECT id FROM businesses WHERE owner_user_id = ?)').run(userId);
    d.prepare('DELETE FROM businesses WHERE owner_user_id = ?').run(userId);
    for (const table of ['google_sheets', 'google_gmail', 'meta_pages']) d.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
  })();
}

export function saveBusiness(ownerUserId, value) {
  const d = requireDb();
  const row = {
    name: value.name,
    category: value.category,
    description: value.description,
    website: value.website,
    email: value.email,
    phone: value.phone,
    address: value.address,
    working_days: JSON.stringify(value.workingDays),
    open_time: value.openTime,
    close_time: value.closeTime,
    timezone: value.timezone,
    logo_url: value.logoUrl,
    currency: value.currency || 'BDT',
    slug: value.slug || ''
  };
  d.transaction(() => {
    const existing = d.prepare('SELECT id FROM businesses WHERE owner_user_id = ?').get(ownerUserId);
    if (existing) {
      d.prepare(
        `UPDATE businesses SET ${BUSINESS_FIELDS.map((f) => `${f} = @${f}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`
      ).run({ ...row, id: existing.id });
    } else {
      const info = d
        .prepare(`INSERT INTO businesses (owner_user_id, ${BUSINESS_FIELDS.join(', ')}) VALUES (@owner, ${BUSINESS_FIELDS.map((f) => `@${f}`).join(', ')})`)
        .run({ ...row, owner: ownerUserId });
      d.prepare("INSERT OR IGNORE INTO business_members (business_id, user_id, role) VALUES (?, ?, 'owner')").run(info.lastInsertRowid, ownerUserId);
    }
  })();
  return getBusiness(ownerUserId);
}

// ── Google Calendar connection (tokens are stored encrypted) ────────────

export function getCalendarConnection(userId) {
  const row = requireDb().prepare('SELECT * FROM google_calendar WHERE user_id = ?').get(userId);
  if (!row) return null;
  let calendars = ['primary'];
  try {
    const parsed = JSON.parse(row.calendars);
    if (Array.isArray(parsed) && parsed.length) calendars = parsed.map(String);
  } catch {
    // keep the default
  }
  return { ...row, calendars };
}

export function saveCalendarConnection(userId, { googleEmail, accessToken, refreshToken, expiresAt, scope }) {
  requireDb()
    .prepare(
      `INSERT INTO google_calendar (user_id, google_email, access_token, refresh_token, expires_at, scope, connected_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'), NULL)
       ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, access_token = excluded.access_token,
         refresh_token = COALESCE(excluded.refresh_token, google_calendar.refresh_token), expires_at = excluded.expires_at,
         scope = excluded.scope, connected_at = excluded.connected_at, last_error = NULL`
    )
    .run(userId, googleEmail || '', accessToken, refreshToken, Number(expiresAt) || 0, scope || '');
  return getCalendarConnection(userId);
}

export function updateCalendarAccess(userId, { accessToken, expiresAt }) {
  requireDb()
    .prepare('UPDATE google_calendar SET access_token = ?, expires_at = ?, last_error = NULL WHERE user_id = ?')
    .run(accessToken, Number(expiresAt) || 0, userId);
}

export function setCalendarStatus(userId, { error = null, synced = false } = {}) {
  requireDb()
    .prepare(`UPDATE google_calendar SET last_error = ?, last_sync_at = CASE WHEN ? THEN datetime('now') ELSE last_sync_at END WHERE user_id = ?`)
    .run(error ? String(error).slice(0, 300) : null, synced ? 1 : 0, userId);
}

export function setCalendarSelection(userId, calendars) {
  requireDb().prepare('UPDATE google_calendar SET calendars = ? WHERE user_id = ?').run(JSON.stringify(calendars), userId);
}

export function deleteCalendarConnection(userId) {
  requireDb().prepare('DELETE FROM google_calendar WHERE user_id = ?').run(userId);
}

// ── Google Sheets connection (tokens are stored encrypted) ──────────────

export function getSheetsConnection(userId) {
  return requireDb().prepare('SELECT * FROM google_sheets WHERE user_id = ?').get(userId) || null;
}

export function saveSheetsConnection(userId, { googleEmail, accessToken, refreshToken, expiresAt, scope }) {
  requireDb()
    .prepare(
      `INSERT INTO google_sheets (user_id, google_email, access_token, refresh_token, expires_at, scope, connected_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, access_token = excluded.access_token,
         refresh_token = COALESCE(excluded.refresh_token, google_sheets.refresh_token), expires_at = excluded.expires_at,
         scope = excluded.scope, connected_at = excluded.connected_at`
    )
    .run(userId, googleEmail || '', accessToken, refreshToken, Number(expiresAt) || 0, scope || '');
  return getSheetsConnection(userId);
}

export function updateSheetsAccess(userId, { accessToken, expiresAt }) {
  requireDb()
    .prepare('UPDATE google_sheets SET access_token = ?, expires_at = ? WHERE user_id = ?')
    .run(accessToken, Number(expiresAt) || 0, userId);
}

export function deleteSheetsConnection(userId) {
  requireDb().prepare('DELETE FROM google_sheets WHERE user_id = ?').run(userId);
}

// ── Gmail connection (tokens are stored encrypted) ──────────────────────

export function getGmailConnection(userId) {
  return requireDb().prepare('SELECT * FROM google_gmail WHERE user_id = ?').get(userId) || null;
}

export function saveGmailConnection(userId, { googleEmail, accessToken, refreshToken, expiresAt, scope }) {
  requireDb()
    .prepare(
      `INSERT INTO google_gmail (user_id, google_email, access_token, refresh_token, expires_at, scope, connected_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, access_token = excluded.access_token,
         refresh_token = COALESCE(excluded.refresh_token, google_gmail.refresh_token), expires_at = excluded.expires_at,
         scope = excluded.scope, connected_at = excluded.connected_at`
    )
    .run(userId, googleEmail || '', accessToken, refreshToken, Number(expiresAt) || 0, scope || '');
  return getGmailConnection(userId);
}

export function updateGmailAccess(userId, { accessToken, expiresAt }) {
  requireDb()
    .prepare('UPDATE google_gmail SET access_token = ?, expires_at = ? WHERE user_id = ?')
    .run(accessToken, Number(expiresAt) || 0, userId);
}

export function deleteGmailConnection(userId) {
  requireDb().prepare('DELETE FROM google_gmail WHERE user_id = ?').run(userId);
}

// ── Meta (Facebook Pages and Instagram) ──
export function listMetaPages(userId) {
  return requireDb().prepare('SELECT * FROM meta_pages WHERE user_id = ? ORDER BY connected_at').all(userId);
}

export function getMetaPage(pageId) {
  return requireDb().prepare('SELECT * FROM meta_pages WHERE page_id = ?').get(String(pageId)) || null;
}

export function getMetaPageByInstagram(igId) {
  return requireDb().prepare('SELECT * FROM meta_pages WHERE ig_id = ?').get(String(igId)) || null;
}

export function saveMetaPage({ pageId, userId, pageName = '', igId = null, igUsername = '', pageToken }) {
  requireDb()
    .prepare(
      `INSERT INTO meta_pages (page_id, user_id, page_name, ig_id, ig_username, page_token)
       VALUES (@pageId, @userId, @pageName, @igId, @igUsername, @pageToken)
       ON CONFLICT(page_id) DO UPDATE SET user_id = @userId, page_name = @pageName, ig_id = @igId,
         ig_username = @igUsername, page_token = @pageToken, connected_at = datetime('now')`
    )
    .run({ pageId: String(pageId), userId, pageName, igId: igId ? String(igId) : null, igUsername, pageToken });
}

export function deleteMetaPage(userId, pageId) {
  return requireDb().prepare('DELETE FROM meta_pages WHERE user_id = ? AND page_id = ?').run(userId, String(pageId)).changes > 0;
}

export function closeMasterDb() {
  db?.close();
  db = null;
}
