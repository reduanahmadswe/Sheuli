// Account security for the gateway, kept in the master DB:
// - login sessions that can be ended on every device (session_version),
// - single-use links for password reset and email checks,
// - a record of sign ups and logins with their network and device,
// - the free-trial guard: one free trial per person, device and network,
// - the super admin's action log and server alerts.
import crypto from 'node:crypto';
import net from 'node:net';
import { getMasterDb, getUserById, addCredit, emailKey } from './master.js';

const db = () => getMasterDb();
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// ── Sessions ────────────────────────────────────────────────────────────
// The signed cookie holds "<user id>.<session version>". Raising the version
// makes every cookie issued before it worthless.

export const sessionValue = (user) => `${user.id}.${Number(user.session_version) || 0}`;

export function userFromSession(value) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value || ''));
  if (!match) return null;
  const user = getUserById(Number(match[1]));
  if (!user || user.disabled) return null;
  // Cookies from before versions existed carry only the id: valid until the
  // first "log out everywhere".
  const version = match[2] === undefined ? 0 : Number(match[2]);
  return version === (Number(user.session_version) || 0) ? user : null;
}

export function endAllSessions(userId) {
  db().prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').run(userId);
  return getUserById(userId);
}

// ── Where a request comes from ──────────────────────────────────────────

const ID_RE = /^[A-Za-z0-9_-]{16,80}$/;
export const cleanId = (value) => (ID_RE.test(String(value || '')) ? String(value) : '');

// Loopback and private addresses say nothing about who is behind them (a
// proxy without X-Forwarded-For would make everyone look like 127.0.0.1).
export function isPublicIp(ip) {
  const addr = String(ip || '').replace(/^::ffff:/, '');
  if (!net.isIP(addr)) return false;
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier NAT inside
    return true;
  }
  const lower = addr.toLowerCase();
  return !(lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80'));
}

export const normalIp = (ip) => String(ip || '').replace(/^::ffff:/, '').slice(0, 64);

// ── Auth events ─────────────────────────────────────────────────────────

export function recordAuthEvent({ userId = null, email = '', kind, origin = {} }) {
  db()
    .prepare(
      `INSERT INTO auth_events (user_id, email, kind, ip, device, device_alt, fp, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      String(email || '').slice(0, 120),
      kind,
      normalIp(origin.ip),
      origin.device || '',
      origin.deviceAlt || '',
      origin.fp || '',
      String(origin.userAgent || '').slice(0, 300)
    );
}

export function listAuthEvents(userId, limit = 30) {
  return db()
    .prepare(
      `SELECT kind, ip, device, device_alt AS deviceAlt, fp, user_agent AS userAgent, created_at AS createdAt
       FROM auth_events WHERE user_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(userId, limit);
}

// Other accounts seen on the same device, browser or network as this one.
export function relatedAccounts(userId) {
  const d = db();
  const user = getUserById(userId);
  if (!user) return [];
  const mine = d
    .prepare("SELECT DISTINCT ip, device, device_alt, fp FROM auth_events WHERE user_id = ? AND kind != 'login_failed'")
    .all(userId);
  const devices = new Set([user.signup_device, ...mine.flatMap((e) => [e.device, e.device_alt])].filter(Boolean));
  const fps = new Set([user.signup_fp, ...mine.map((e) => e.fp)].filter(Boolean));
  const ips = new Set([user.signup_ip, ...mine.map((e) => e.ip)].filter((ip) => ip && isPublicIp(ip)));

  const found = new Map();
  const add = (id, why) => {
    if (id === userId) return;
    const entry = found.get(id) || new Set();
    entry.add(why);
    found.set(id, entry);
  };
  const others = (column, values) => {
    const list = [...values];
    if (!list.length) return [];
    const marks = list.map(() => '?').join(',');
    return d
      .prepare(`SELECT DISTINCT user_id AS id FROM auth_events WHERE user_id IS NOT NULL AND kind != 'login_failed' AND ${column} IN (${marks})`)
      .all(...list)
      .concat(d.prepare(`SELECT id FROM users WHERE signup_${column === 'device_alt' ? 'device' : column} IN (${marks})`).all(...list));
  };
  for (const row of [...others('device', devices), ...others('device_alt', devices)]) add(row.id, 'device');
  for (const row of others('fp', fps)) add(row.id, 'browser');
  for (const row of others('ip', ips)) add(row.id, 'network');
  const key = user.email_key || emailKey(user.email);
  for (const row of d.prepare('SELECT id FROM users WHERE email_key = ?').all(key)) add(row.id, 'email');

  return [...found.entries()]
    .map(([id, why]) => {
      const other = getUserById(id);
      return other && { id, email: other.email, name: other.name, trialStatus: other.trial_status, role: other.role, disabled: Boolean(other.disabled), why: [...why] };
    })
    .filter(Boolean)
    .slice(0, 50);
}

// ── Free trial guard ────────────────────────────────────────────────────

// Throwaway inboxes: an account still works, it just gets no free points.
const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', 'tempmail.com',
  'temp-mail.org', 'tempmail.net', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc',
  'throwawaymail.com', 'fakeinbox.com', 'mintemail.com', 'emailondeck.com', 'tempail.com', 'moakt.com', 'mohmal.com',
  '1secmail.com', 'tmpmail.org', 'tmpmail.net', 'burnermail.io', 'mail.tm', 'tempr.email', 'discard.email', 'spamgourmet.com',
  'mailnesia.com', 'mytemp.email', 'emailfake.com', 'luxusmail.org', 'inboxkitten.com', 'trashmail.de', 'grr.la'
]);
export const isDisposableEmail = (email) => DISPOSABLE.has(String(email || '').split('@')[1]?.toLowerCase() || '');

export function trialRules(env = process.env) {
  const n = (name, fallback) => {
    const v = Number(env[name]);
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return { perIp: n('TRIAL_PER_IP', 1), ipDays: n('TRIAL_IP_DAYS', 30) };
}

const HAD_TRIAL = "trial_status IN ('granted', 'legacy') AND role != 'superadmin'";

// Why this account may not get the free trial, or null if it may. Looks at
// the email (Gmail aliases count as one), the device id (cookie and saved id),
// the browser fingerprint together with the network, and the network alone.
export function trialBlockReason({ userId, email, origin = {}, env = process.env }) {
  const d = db();
  if (isDisposableEmail(email)) return 'disposable';

  const key = emailKey(email);
  if (d.prepare(`SELECT 1 FROM users WHERE id != ? AND email_key = ? AND ${HAD_TRIAL}`).get(userId, key)) return 'email';

  const devices = [origin.device, origin.deviceAlt].filter(Boolean);
  for (const device of devices) {
    const viaSignup = d.prepare(`SELECT 1 FROM users WHERE id != ? AND signup_device = ? AND ${HAD_TRIAL}`).get(userId, device);
    const viaEvents = d
      .prepare(
        `SELECT 1 FROM auth_events e JOIN users u ON u.id = e.user_id
         WHERE e.user_id != ? AND e.kind != 'login_failed' AND (e.device = ? OR e.device_alt = ?) AND u.trial_status IN ('granted', 'legacy') AND u.role != 'superadmin'`
      )
      .get(userId, device, device);
    if (viaSignup || viaEvents) return 'device';
  }

  const ip = normalIp(origin.ip);
  const publicIp = isPublicIp(ip);
  if (origin.fp && publicIp) {
    const sameBrowser = d
      .prepare(
        `SELECT 1 FROM auth_events e JOIN users u ON u.id = e.user_id
         WHERE e.user_id != ? AND e.kind != 'login_failed' AND e.fp = ? AND e.ip = ? AND u.trial_status IN ('granted', 'legacy')`
      )
      .get(userId, origin.fp, ip);
    if (sameBrowser) return 'device';
  }

  const { perIp, ipDays } = trialRules(env);
  if (publicIp && perIp > 0) {
    const used = d
      .prepare(
        `SELECT COUNT(*) AS n FROM users WHERE id != ? AND signup_ip = ? AND trial_status = 'granted'
         AND trial_at >= datetime('now', ?)`
      )
      .get(userId, ip, `-${ipDays} days`).n;
    if (used >= perIp) return 'network';
  }
  return null;
}

export function grantTrial(userId, amountUsd, { note = 'Free signup credit', byUserId = null } = {}) {
  db().transaction(() => {
    if (amountUsd > 0) addCredit(userId, amountUsd, note, byUserId);
    db().prepare("UPDATE users SET trial_status = 'granted', trial_reason = NULL, trial_at = ? WHERE id = ?").run(nowSql(), userId);
  })();
  return getUserById(userId);
}

export function setTrialStatus(userId, status, reason = null) {
  db().prepare('UPDATE users SET trial_status = ?, trial_reason = ? WHERE id = ?').run(status, reason, userId);
  return getUserById(userId);
}

// Gives the free trial if nothing says this person already had one.
export function settleTrial(user, { amountUsd, origin, env = process.env }) {
  if (!user || user.role === 'superadmin' || !['pending', 'legacy'].includes(user.trial_status)) return user;
  const reason = trialBlockReason({ userId: user.id, email: user.email, origin, env });
  if (reason) return setTrialStatus(user.id, 'blocked', reason);
  return grantTrial(user.id, amountUsd);
}

export function markEmailVerified(userId) {
  db().prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
  return getUserById(userId);
}

export function backfillEmailKeys() {
  const d = db();
  const rows = d.prepare('SELECT id, email FROM users WHERE email_key IS NULL').all();
  const set = d.prepare('UPDATE users SET email_key = ? WHERE id = ?');
  d.transaction(() => rows.forEach((r) => set.run(emailKey(r.email), r.id)))();
  d.prepare("UPDATE users SET trial_status = 'none' WHERE role = 'superadmin' AND trial_status = 'legacy'").run();
  return rows.length;
}

// ── Single-use links ────────────────────────────────────────────────────

const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export function createAuthToken(userId, kind, ttlMs) {
  const token = crypto.randomBytes(32).toString('base64url');
  const d = db();
  d.transaction(() => {
    // Only the newest link of each kind works.
    d.prepare('DELETE FROM auth_tokens WHERE user_id = ? AND kind = ?').run(userId, kind);
    d.prepare('INSERT INTO auth_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)').run(hash(token), userId, kind, Date.now() + ttlMs);
  })();
  return token;
}

// The account the link belongs to, or null if it is unknown, used or expired.
export function checkAuthToken(token, kind) {
  if (!token || String(token).length > 200) return null;
  const row = db().prepare('SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = ?').get(hash(token), kind);
  if (!row || row.used_at || row.expires_at < Date.now()) return null;
  const user = getUserById(row.user_id);
  return user && !user.disabled ? user : null;
}

export function useAuthToken(token, kind) {
  const d = db();
  return d.transaction(() => {
    const user = checkAuthToken(token, kind);
    if (!user) return null;
    d.prepare('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?').run(nowSql(), hash(token));
    return user;
  })();
}

export function purgeAuthTokens() {
  db().prepare('DELETE FROM auth_tokens WHERE expires_at < ?').run(Date.now() - 7 * 86400000);
}

// ── Attempt limits ──────────────────────────────────────────────────────

// Counts attempts per key in a window; after `max` the key is locked until
// the window ends. Old keys are swept so the map cannot grow for ever.
export function createLimiter(max, windowMs) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (now - entry.start > windowMs) hits.delete(key);
  }, Math.min(windowMs, 10 * 60_000));
  sweep.unref?.();
  const limiter = (key) => {
    if (!key) return false;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now - entry.start > windowMs) {
      hits.set(key, { start: now, count: 1 });
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  };
  limiter.blocked = (key) => {
    const entry = key && hits.get(key);
    return Boolean(entry && Date.now() - entry.start <= windowMs && entry.count >= max);
  };
  limiter.reset = (key) => hits.delete(key);
  return limiter;
}

// ── Super admin action log ──────────────────────────────────────────────

export function logAdminAction({ admin, action, target = null, detail = {}, ip = '' }) {
  db()
    .prepare(
      `INSERT INTO admin_actions (admin_id, admin_email, action, target_user_id, target_email, detail, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(admin?.id || null, admin?.email || '', action, target?.id || null, target?.email || '', JSON.stringify(detail || {}).slice(0, 2000), normalIp(ip));
}

export function listAdminActions({ limit = 100, before = 0, action = '', userId = 0, q = '' } = {}) {
  const where = [];
  const args = [];
  if (before) {
    where.push('id < ?');
    args.push(before);
  }
  if (action) {
    where.push('action = ?');
    args.push(action);
  }
  if (userId) {
    where.push('target_user_id = ?');
    args.push(userId);
  }
  if (q) {
    where.push('(admin_email LIKE ? OR target_email LIKE ? OR detail LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const rows = db()
    .prepare(`SELECT * FROM admin_actions ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`)
    .all(...args, Math.min(500, Math.max(1, limit)));
  return rows.map((r) => {
    let detail = {};
    try {
      detail = JSON.parse(r.detail || '{}');
    } catch {
      detail = {};
    }
    return {
      id: r.id,
      action: r.action,
      admin: { id: r.admin_id, email: r.admin_email },
      target: r.target_user_id || r.target_email ? { id: r.target_user_id, email: r.target_email } : null,
      detail,
      ip: r.ip,
      createdAt: r.created_at
    };
  });
}

// ── Server alerts ───────────────────────────────────────────────────────

export function storeAlert({ kind, title, body = '', userId = null, delivered = [] }) {
  db()
    .prepare('INSERT INTO admin_alerts (kind, title, body, user_id, delivered) VALUES (?, ?, ?, ?, ?)')
    .run(kind, String(title).slice(0, 200), String(body).slice(0, 2000), userId, delivered.join(','));
}

export function listAlerts(limit = 50) {
  return db()
    .prepare('SELECT id, kind, title, body, user_id AS userId, delivered, seen, created_at AS createdAt FROM admin_alerts ORDER BY id DESC LIMIT ?')
    .all(limit)
    .map((a) => ({ ...a, seen: Boolean(a.seen), delivered: a.delivered ? a.delivered.split(',') : [] }));
}

export const countUnseenAlerts = () => db().prepare('SELECT COUNT(*) AS n FROM admin_alerts WHERE seen = 0').get().n;

export function markAlertsSeen() {
  db().prepare('UPDATE admin_alerts SET seen = 1 WHERE seen = 0').run();
}

// Google sign ups are created by googleAuth.js; this adds where they came from.
export function setSignupOrigin(userId, origin = {}) {
  db()
    .prepare('UPDATE users SET signup_ip = ?, signup_device = ?, signup_fp = ? WHERE id = ?')
    .run(normalIp(origin.ip) || null, origin.device || origin.deviceAlt || null, origin.fp || null, userId);
}
