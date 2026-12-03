// Local payments: users buy credit with bKash, Nagad, Rocket or a bank
// transfer, then send the transaction ID. A super admin checks the payment
// and approves it, which adds the credit. No card gateway is involved.
// Tables live in the master DB next to users and credit_log.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMasterDb, addCredit, getUserById } from './master.js';

// ── Pricing ─────────────────────────────────────────────────────────────
// Users see credit as points; internally everything stays in USD, which is
// what the AI costs are priced in (models.js). The taka price of credit is
// the dollar rate plus our margin, then VAT on top of that.
export const POINTS_PER_USD = 10000;
const envNumber = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
export const PRICING = Object.freeze({
  takaPerUsd: envNumber('TAKA_PER_USD', 126),
  margin: envNumber('CREDIT_MARGIN', 0.1),
  vat: envNumber('CREDIT_VAT', 0.15)
});

// What one USD of AI credit costs the user (VAT included) in each currency, for
// showing spending as money. Euro uses a fixed rate (TAKA_PER_EUR).
export function moneyRates() {
  const BDT = PRICING.takaPerUsd * (1 + PRICING.margin) * (1 + PRICING.vat);
  return { BDT, USD: BDT / PRICING.takaPerUsd, EUR: BDT / envNumber('TAKA_PER_EUR', 147) };
}

const twoDp = (n) => Math.round(n * 100) / 100;

// What a user pays for `usd` of credit: subtotal (rate + margin), VAT, and
// the total rounded up to a whole taka, which is what they send.
export function priceFor(usd) {
  const subtotal = twoDp(usd * PRICING.takaPerUsd * (1 + PRICING.margin));
  const vat = twoDp(subtotal * PRICING.vat);
  return { subtotal, vat, total: Math.ceil(twoDp(subtotal + vat)) };
}

// "Bangla QR" is the national QR: one code that bKash, Nagad, Rocket, Cellfin
// and most bank apps can pay.
export const METHOD_KINDS = ['banglaqr', 'bkash', 'nagad', 'rocket', 'bank'];
export const ACCOUNT_TYPES = ['personal', 'agent', 'merchant', 'bank'];
export const MAX_PENDING_PER_USER = 3;

export function ensureBillingSchema() {
  getMasterDb().exec(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      account_type TEXT NOT NULL DEFAULT 'personal',
      instructions TEXT NOT NULL DEFAULT '',
      qr_file TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS credit_packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      price_bdt REAL NOT NULL,
      credit_usd REAL NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS topup_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      package_id INTEGER,
      price_bdt REAL NOT NULL,
      credit_usd REAL NOT NULL,
      method_id INTEGER,
      method_kind TEXT NOT NULL,
      method_label TEXT NOT NULL DEFAULT '',
      sender TEXT NOT NULL DEFAULT '',
      trx_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS topup_status ON topup_requests (status, id);
    CREATE INDEX IF NOT EXISTS topup_user ON topup_requests (user_id, id);
    CREATE INDEX IF NOT EXISTS topup_trx ON topup_requests (method_kind, trx_id);
    CREATE TABLE IF NOT EXISTS billing_meta (key TEXT PRIMARY KEY, value TEXT);
    -- Transaction IDs of deleted accounts' payments: only the ID, nothing
    -- about the person, so the same payment cannot be claimed twice.
    CREATE TABLE IF NOT EXISTS used_trx (
      method_kind TEXT NOT NULL,
      trx_id TEXT NOT NULL,
      PRIMARY KEY (method_kind, trx_id)
    );
  `);
}

const DEFAULT_QR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'banglaqr-bornosoft.png');

// First start only: Bornosoft's Bangla QR (TallyPay) and three packages, so
// buying works right after deploy. The admin can change or delete them; they
// are never added back.
export function seedBillingDefaults(qrDir) {
  const d = getMasterDb();
  if (d.prepare("SELECT 1 FROM billing_meta WHERE key = 'seeded'").get()) return false;
  d.transaction(() => {
    if (!d.prepare('SELECT 1 FROM payment_methods LIMIT 1').get()) {
      const { value } = validateMethod({
        kind: 'banglaqr',
        label: 'Bangla QR (any app)',
        accountName: 'Bornosoft',
        accountNumber: '01616-087323',
        accountType: 'merchant',
        instructions:
          'Open bKash, Nagad, Rocket, Cellfin or your bank app → QR scan → scan this code → enter the amount → PIN. বিকাশ, নগদ, রকেট, সেলফিন বা ব্যাংক অ্যাপে QR স্ক্যান করে টাকার পরিমাণ লিখে PIN দিন।'
      });
      const method = createMethod(value);
      if (qrDir && fs.existsSync(DEFAULT_QR)) {
        fs.mkdirSync(qrDir, { recursive: true });
        const file = `method-${method.id}-banglaqr.png`;
        fs.copyFileSync(DEFAULT_QR, path.join(qrDir, file));
        setMethodQr(method.id, file);
      }
    }
    if (!d.prepare('SELECT 1 FROM credit_packages LIMIT 1').get()) {
      [
        { points: 10000, label: 'Starter' },
        { points: 50000, label: 'Popular' },
        { points: 100000, label: 'Best for busy people' }
      ].forEach((p, i) => createPackage(validatePackage({ ...p, sort: i }).value));
    }
    d.prepare("INSERT INTO billing_meta (key, value) VALUES ('seeded', datetime('now'))").run();
  })();
  return true;
}

const db = () => getMasterDb();
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// ── Payment methods ─────────────────────────────────────────────────────

function methodRow(row, { admin = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    accountName: row.account_name,
    accountNumber: row.account_number,
    accountType: row.account_type,
    instructions: row.instructions,
    hasQr: Boolean(row.qr_file),
    enabled: Boolean(row.enabled),
    sort: row.sort,
    ...(admin && { qrFile: row.qr_file })
  };
}

// Returns { value } or { error } for admin input.
export function validateMethod(input = {}) {
  const kind = String(input.kind || '');
  if (!METHOD_KINDS.includes(kind)) return { error: `kind must be one of ${METHOD_KINDS.join(', ')}` };
  const accountType = String(input.accountType || (kind === 'bank' ? 'bank' : 'personal'));
  if (!ACCOUNT_TYPES.includes(accountType)) return { error: `accountType must be one of ${ACCOUNT_TYPES.join(', ')}` };
  const accountNumber = clean(input.accountNumber, 60);
  if (!accountNumber) return { error: 'Account number is required.' };
  return {
    value: {
      kind,
      label: clean(input.label, 60),
      account_name: clean(input.accountName, 80),
      account_number: accountNumber,
      account_type: accountType,
      instructions: String(input.instructions ?? '').trim().slice(0, 1000),
      enabled: input.enabled === false ? 0 : 1,
      sort: Number.isInteger(input.sort) ? input.sort : 0
    }
  };
}

export function listMethods({ admin = false } = {}) {
  const rows = db()
    .prepare(`SELECT * FROM payment_methods ${admin ? '' : 'WHERE enabled = 1'} ORDER BY sort, id`)
    .all();
  return rows.map((r) => methodRow(r, { admin }));
}

export function getMethod(id) {
  return db().prepare('SELECT * FROM payment_methods WHERE id = ?').get(id);
}

export function createMethod(value) {
  const info = db()
    .prepare(
      `INSERT INTO payment_methods (kind, label, account_name, account_number, account_type, instructions, enabled, sort)
       VALUES (@kind, @label, @account_name, @account_number, @account_type, @instructions, @enabled, @sort)`
    )
    .run(value);
  return methodRow(getMethod(info.lastInsertRowid), { admin: true });
}

export function updateMethod(id, value) {
  db()
    .prepare(
      `UPDATE payment_methods SET kind = @kind, label = @label, account_name = @account_name,
       account_number = @account_number, account_type = @account_type, instructions = @instructions,
       enabled = @enabled, sort = @sort WHERE id = @id`
    )
    .run({ ...value, id });
  return methodRow(getMethod(id), { admin: true });
}

export function setMethodQr(id, file) {
  db().prepare('UPDATE payment_methods SET qr_file = ? WHERE id = ?').run(file, id);
}

// Old requests keep their own copy of the method's name, so deleting is safe.
export function deleteMethod(id) {
  db().prepare('DELETE FROM payment_methods WHERE id = ?').run(id);
}

// ── Packages ────────────────────────────────────────────────────────────

// The price always follows the current PRICING, so a rate change applies to
// every package at once.
function packageRow(row) {
  if (!row) return null;
  const price = priceFor(row.credit_usd);
  return {
    id: row.id,
    points: Math.round(row.credit_usd * POINTS_PER_USD),
    creditUsd: row.credit_usd,
    priceBdt: price.total,
    price,
    label: row.label,
    enabled: Boolean(row.enabled),
    sort: row.sort
  };
}

// The admin chooses how many points a package gives; the price is worked out.
export function validatePackage(input = {}) {
  const points = Math.round(Number(input.points));
  if (!Number.isFinite(points) || points < 1000 || points > 10_000_000) {
    return { error: 'Points must be between 1,000 and 10,000,000.' };
  }
  const creditUsd = points / POINTS_PER_USD;
  return {
    value: {
      price_bdt: priceFor(creditUsd).total,
      credit_usd: creditUsd,
      label: clean(input.label, 40),
      enabled: input.enabled === false ? 0 : 1,
      sort: Number.isInteger(input.sort) ? input.sort : 0
    }
  };
}

export function listPackages({ admin = false } = {}) {
  return db()
    .prepare(`SELECT * FROM credit_packages ${admin ? '' : 'WHERE enabled = 1'} ORDER BY sort, price_bdt, id`)
    .all()
    .map(packageRow);
}

export function getPackage(id) {
  return db().prepare('SELECT * FROM credit_packages WHERE id = ?').get(id);
}

export function createPackage(value) {
  const info = db()
    .prepare('INSERT INTO credit_packages (price_bdt, credit_usd, label, enabled, sort) VALUES (@price_bdt, @credit_usd, @label, @enabled, @sort)')
    .run(value);
  return packageRow(getPackage(info.lastInsertRowid));
}

export function updatePackage(id, value) {
  db()
    .prepare('UPDATE credit_packages SET price_bdt = @price_bdt, credit_usd = @credit_usd, label = @label, enabled = @enabled, sort = @sort WHERE id = @id')
    .run({ ...value, id });
  return packageRow(getPackage(id));
}

export function deletePackage(id) {
  db().prepare('DELETE FROM credit_packages WHERE id = ?').run(id);
}

// ── Top-up requests ─────────────────────────────────────────────────────

function requestRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    priceBdt: row.price_bdt,
    creditUsd: row.credit_usd,
    points: Math.round(row.credit_usd * POINTS_PER_USD),
    methodKind: row.method_kind,
    methodLabel: row.method_label,
    sender: row.sender,
    trxId: row.trx_id,
    status: row.status,
    adminNote: row.admin_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    ...(row.user_email !== undefined && { userEmail: row.user_email, userName: row.user_name })
  };
}

const BD_MOBILE = /^(?:\+?88)?01[3-9]\d{8}$/;
const TRX_ID = /^[A-Za-z0-9-]{6,40}$/;

// A user's request to buy a package. Returns { request } or { error }.
export function createTopupRequest(userId, input = {}) {
  const pkg = getPackage(Number(input.packageId));
  if (!pkg || !pkg.enabled) return { error: 'Choose a credit package.' };
  const method = getMethod(Number(input.methodId));
  if (!method || !method.enabled) return { error: 'Choose a payment method.' };

  const trxId = String(input.trxId || '').trim().toUpperCase();
  if (!TRX_ID.test(trxId)) return { error: 'Enter the transaction ID from your payment message.' };
  const sender = String(input.sender || '').replace(/[\s-]/g, '');
  if (method.kind !== 'bank' && !BD_MOBILE.test(sender)) return { error: 'Enter the mobile number you paid from, like 01XXXXXXXXX.' };
  if (method.kind === 'bank' && !sender) return { error: 'Enter the account name or number you paid from.' };

  const d = db();
  return d.transaction(() => {
    const pending = d.prepare("SELECT COUNT(*) AS n FROM topup_requests WHERE user_id = ? AND status = 'pending'").get(userId).n;
    if (pending >= MAX_PENDING_PER_USER) return { error: 'You already have payments waiting for approval. Please wait for them first.' };
    const used = d
      .prepare(
        `SELECT 1 FROM topup_requests WHERE method_kind = ? AND trx_id = ? AND status != 'rejected'
         UNION ALL SELECT 1 FROM used_trx WHERE method_kind = ? AND trx_id = ?`
      )
      .get(method.kind, trxId, method.kind, trxId);
    if (used) return { error: 'This transaction ID has already been submitted.' };
    const info = d
      .prepare(
        `INSERT INTO topup_requests (user_id, package_id, price_bdt, credit_usd, method_id, method_kind, method_label, sender, trx_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, pkg.id, priceFor(pkg.credit_usd).total, pkg.credit_usd, method.id, method.kind, method.label || method.kind, sender.slice(0, 80), trxId);
    return { request: requestRow(d.prepare('SELECT * FROM topup_requests WHERE id = ?').get(info.lastInsertRowid)) };
  })();
}

export function listUserRequests(userId, limit = 20) {
  return db().prepare('SELECT * FROM topup_requests WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit).map(requestRow);
}

export function listRequests({ status = '', limit = 100 } = {}) {
  const where = ['pending', 'approved', 'rejected'].includes(status) ? 'WHERE r.status = ?' : '';
  const sql = `SELECT r.*, u.email AS user_email, u.name AS user_name FROM topup_requests r
               LEFT JOIN users u ON u.id = r.user_id ${where} ORDER BY r.id DESC LIMIT ?`;
  const args = where ? [status, limit] : [limit];
  return db().prepare(sql).all(...args).map(requestRow);
}

export function countPending() {
  return db().prepare("SELECT COUNT(*) AS n FROM topup_requests WHERE status = 'pending'").get().n;
}

// Approve or reject a pending request. Only a pending request changes, so a
// double click can never add the credit twice. Returns { request } or { error }.
export function reviewRequest(id, { approve, adminId, note = '' }) {
  const d = db();
  return d.transaction(() => {
    const row = d.prepare('SELECT * FROM topup_requests WHERE id = ?').get(id);
    if (!row) return { error: 'Request not found.' };
    if (row.status !== 'pending') return { error: `This request was already ${row.status}.` };
    const status = approve ? 'approved' : 'rejected';
    d.prepare(
      "UPDATE topup_requests SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ? AND status = 'pending'"
    ).run(status, String(note || '').trim().slice(0, 300), adminId, id);
    if (approve && getUserById(row.user_id)) {
      const points = Math.round(row.credit_usd * POINTS_PER_USD).toLocaleString('en-US');
      addCredit(row.user_id, row.credit_usd, `Top-up ${points} points · ${row.method_label || row.method_kind} ${row.trx_id} (৳${row.price_bdt})`, adminId);
    }
    return { request: requestRow(d.prepare('SELECT * FROM topup_requests WHERE id = ?').get(id)) };
  })();
}

// ── Admin dashboard figures ─────────────────────────────────────────────

// One row per day for the last `days` days (UTC dates), oldest first, so a
// chart has no gaps.
function dayKeys(days) {
  const out = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function adminStats(days = 30) {
  const d = db();
  const since = `-${days - 1} days`;
  const byDay = (sql) => Object.fromEntries(d.prepare(sql).all(since).map((r) => [r.day, r]));

  const signups = byDay(
    "SELECT date(created_at) AS day, COUNT(*) AS n FROM users WHERE role != 'superadmin' AND date(created_at) >= date('now', ?) GROUP BY day"
  );
  const revenue = byDay(
    "SELECT date(reviewed_at) AS day, SUM(price_bdt) AS bdt, SUM(credit_usd) AS usd, COUNT(*) AS n FROM topup_requests WHERE status = 'approved' AND date(reviewed_at) >= date('now', ?) GROUP BY day"
  );
  const usage = byDay(
    "SELECT date AS day, SUM(cost_usd) AS usd, SUM(calls) AS calls FROM usage_daily WHERE date >= date('now', ?) GROUP BY day"
  );

  const series = dayKeys(days).map((day) => ({
    day,
    signups: signups[day]?.n || 0,
    revenueBdt: revenue[day]?.bdt || 0,
    pointsSold: Math.round((revenue[day]?.usd || 0) * POINTS_PER_USD),
    pointsUsed: Math.round((usage[day]?.usd || 0) * POINTS_PER_USD),
    calls: usage[day]?.calls || 0
  }));

  const one = (sql, ...args) => d.prepare(sql).get(...args);
  const paid = one("SELECT COALESCE(SUM(price_bdt), 0) AS bdt, COALESCE(SUM(credit_usd), 0) AS usd, COUNT(*) AS n FROM topup_requests WHERE status = 'approved'");
  const thisMonth = one(
    "SELECT COALESCE(SUM(price_bdt), 0) AS bdt FROM topup_requests WHERE status = 'approved' AND strftime('%Y-%m', reviewed_at) = strftime('%Y-%m', 'now')"
  );
  const lastMonth = one(
    "SELECT COALESCE(SUM(price_bdt), 0) AS bdt FROM topup_requests WHERE status = 'approved' AND strftime('%Y-%m', reviewed_at) = strftime('%Y-%m', 'now', 'start of month', '-1 month')"
  );
  const buyers = one("SELECT COUNT(DISTINCT user_id) AS n FROM topup_requests WHERE status = 'approved'").n;

  const byKind = d
    .prepare("SELECT kind, SUM(calls) AS calls, SUM(cost_usd) AS usd FROM usage_daily WHERE date >= date('now', ?) GROUP BY kind ORDER BY usd DESC")
    .all(since)
    .map((r) => ({ kind: r.kind, calls: r.calls, points: Math.round(r.usd * POINTS_PER_USD) }));

  const topUsers = d
    .prepare(
      `SELECT u.id, u.email, u.name, SUM(x.cost_usd) AS usd, SUM(x.calls) AS calls
       FROM usage_daily x JOIN users u ON u.id = x.user_id
       WHERE x.date >= date('now', ?) GROUP BY u.id ORDER BY usd DESC LIMIT 8`
    )
    .all(since)
    .map((r) => ({ id: r.id, email: r.email, name: r.name, calls: r.calls, points: Math.round(r.usd * POINTS_PER_USD) }));

  return {
    days,
    series,
    totals: {
      revenueBdt: paid.bdt,
      revenueThisMonthBdt: thisMonth.bdt,
      revenueLastMonthBdt: lastMonth.bdt,
      paymentsApproved: paid.n,
      pointsSold: Math.round(paid.usd * POINTS_PER_USD),
      buyers,
      pending: countPending()
    },
    byKind,
    topUsers
  };
}
