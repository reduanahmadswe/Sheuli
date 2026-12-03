// SaaS gateway: the only public entry point.
//
// - User accounts (sign up / log in), credit balances and the super-admin
//   panel live in the master DB (master.js).
// - Every user gets their own bot: a separate `index.js` process with its own
//   STORAGE_DIR (own WhatsApp session, contacts, settings, logs). That keeps
//   users fully isolated without changing the single-user bot code.
// - Super admins only manage accounts and roles. They never get a bot, so they
//   cannot link a WhatsApp account (see roles.js).
// - The gateway serves the dashboard and forwards each logged-in user's
//   /api and /socket.io traffic to their own bot, adding a secret header the
//   bot checks (see middleware/auth.js#hasInternalAuth).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';
import cookie from 'cookie';
import httpProxy from 'http-proxy';
import pino from 'pino';

import {
  openMasterDb,
  closeMasterDb,
  getUserById,
  getUserByEmail,
  createUser,
  setUserRole,
  setUserPassword,
  verifyPassword,
  touchLogin,
  listUsers,
  setUserDisabled,
  addCredit,
  getCreditLog,
  getUsage,
  publicUser,
  setAccountType,
  ACCOUNT_TYPES,
  getBusiness,
  saveBusiness,
  getGmailConnection,
  getCalendarConnection,
  getSheetsConnection
} from './master.js';
import { deletionError, deleteAccount, lastUsedOn, purgeDeleted } from './accountDeletion.js';
import { decryptSecret } from './secrets.js';
import { googleConfig, revokeToken } from './google.js';
import { createGoogleAuth, createGoogleAccountRoutes } from './googleAuth.js';
import { validateBusiness } from './business.js';
import { mountFrontend } from './frontend.js';
import { isSuperAdmin, canHaveBot, isProtectedAccount, roleChangeError } from './roles.js';
import {
  ensureBillingSchema,
  seedBillingDefaults,
  PRICING,
  POINTS_PER_USD,
  listMethods,
  getMethod,
  validateMethod,
  createMethod,
  updateMethod,
  deleteMethod,
  setMethodQr,
  listPackages,
  validatePackage,
  createPackage,
  updatePackage,
  deletePackage,
  getPackage,
  createTopupRequest,
  listUserRequests,
  listRequests,
  countPending,
  reviewRequest,
  adminStats
} from './billing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(rootDir, '.env') });

const log = pino({ base: { app: 'gateway' } });

const env = process.env;
const PORT = Number(env.PORT) || 5000;
const STORAGE_DIR = path.resolve(rootDir, env.STORAGE_DIR || './');
const MASTER_DB_PATH = path.join(STORAGE_DIR, 'master', 'master.db');
const TENANTS_DIR = path.join(STORAGE_DIR, 'tenants');
// Folders of deleted accounts wait here before they are erased.
const DELETED_DIR = path.join(STORAGE_DIR, 'deleted');
const SESSION_SECRET = env.SESSION_SECRET || 'ai-helper-dev-secret-change-me';
const FREE_CREDIT = Number(env.FREE_CREDIT_USD ?? 1);
const MAX_BOTS = Number(env.MAX_BOTS) || 12;
const BOT_BASE_PORT = Number(env.BOT_BASE_PORT) || 4100;
const ALLOW_SIGNUP = env.ALLOW_SIGNUP !== 'false';
// New random secret on every gateway start; bots get it when spawned.
const INTERNAL_SECRET = crypto.randomBytes(32).toString('hex');
const COOKIE = 'aih_uid';
const ASSISTANT_NAME = 'Sheuli';
const ENV_ADMIN_EMAIL = (env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
const NO_BOT_FOR_ADMIN = 'Super admin accounts have no WhatsApp assistant.';

openMasterDb(MASTER_DB_PATH);
// Payment QR images uploaded by the super admin.
const QR_DIR = path.join(STORAGE_DIR, 'master', 'payment-qr');
ensureBillingSchema();
seedBillingDefaults(QR_DIR);

const purge = () => {
  try {
    const removed = purgeDeleted(DELETED_DIR);
    if (removed) log.info({ removed }, 'Erased folders of deleted accounts');
  } catch (err) {
    log.warn({ err: err.message }, 'Could not erase old deleted folders');
  }
};
purge();
setInterval(purge, 24 * 60 * 60_000).unref();

// ── Super admin seed ─────────────────────────────────────────────────────

function seedSuperAdmin() {
  const email = ENV_ADMIN_EMAIL;
  const password = env.SUPER_ADMIN_PASSWORD || '';
  if (!email || !password) {
    log.warn('SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD not set — no super admin seeded');
    return;
  }
  const user = getUserByEmail(email);
  if (!user) {
    createUser({ email, name: 'Super Admin', password, role: 'superadmin' });
    log.info({ email }, 'Seeded super admin');
    return;
  }
  if (!isSuperAdmin(user)) {
    setUserRole(user.id, 'superadmin');
    log.info({ email }, 'Promoted existing user to super admin');
  }
  if (user.disabled) setUserDisabled(user.id, false);
}

seedSuperAdmin();

// Data from the old single-user app belongs to no account. It is left where it
// is (never handed to a super admin, who cannot run WhatsApp).
if (fs.existsSync(path.join(STORAGE_DIR, 'data', 'sheuli.db'))) {
  log.warn({ dir: STORAGE_DIR }, 'Old single-user data found; it is not attached to any account (see README)');
}

// ── Per-user bot processes ───────────────────────────────────────────────

const bots = new Map(); // userId -> { proc, port, ready, stopping, restarts, error }

const botPort = (userId) => BOT_BASE_PORT + Number(userId);
const botDir = (userId) => path.join(TENANTS_DIR, String(userId));

function botStatus(userId) {
  const bot = bots.get(Number(userId));
  if (!bot) return { running: false, ready: false };
  return { running: Boolean(bot.proc), ready: bot.ready, error: bot.error || null };
}

function runningCount() {
  return [...bots.values()].filter((b) => b.proc).length;
}

function childEnv(userId) {
  const {
    SUPER_ADMIN_EMAIL,
    SUPER_ADMIN_PASSWORD,
    DASHBOARD_PASSWORD,
    ...rest
  } = process.env;
  return {
    ...rest,
    TENANT_MODE: '1',
    TENANT_ID: String(userId),
    PORT: String(botPort(userId)),
    STORAGE_DIR: botDir(userId),
    MASTER_DB_PATH,
    INTERNAL_SECRET
  };
}

async function waitUntilReady(userId, bot) {
  for (let i = 0; i < 60 && bot.proc && !bot.stopping; i += 1) {
    const ok = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port: bot.port, path: '/health', timeout: 1500 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => req.destroy());
    });
    if (ok) {
      bot.ready = true;
      bot.restarts = 0;
      log.info({ userId }, 'Bot ready');
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// The only place a bot is ever spawned, so the role check here covers sign up,
// log in, restarts and boot.
function startBot(userId) {
  userId = Number(userId);
  const account = getUserById(userId);
  if (!canHaveBot(account)) {
    const error = isSuperAdmin(account) ? NO_BOT_FOR_ADMIN : 'This account is not active.';
    return { proc: null, port: botPort(userId), ready: false, stopping: false, restarts: 0, error };
  }
  const existing = bots.get(userId);
  if (existing?.proc) return existing;
  if (runningCount() >= MAX_BOTS) {
    const bot = { proc: null, port: botPort(userId), ready: false, stopping: false, restarts: 0, error: 'Server is full right now. Please contact the admin.' };
    bots.set(userId, bot);
    log.warn({ userId, max: MAX_BOTS }, 'Bot not started: MAX_BOTS reached');
    return bot;
  }

  fs.mkdirSync(botDir(userId), { recursive: true });
  const bot = existing || { restarts: 0 };
  Object.assign(bot, { port: botPort(userId), ready: false, stopping: false, error: null });
  bot.proc = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    env: childEnv(userId),
    stdio: ['ignore', 'inherit', 'inherit']
  });
  bots.set(userId, bot);
  log.info({ userId, port: bot.port, pid: bot.proc.pid }, 'Bot started');

  bot.proc.on('exit', (code, signal) => {
    bot.proc = null;
    bot.ready = false;
    if (bot.stopping) return;
    bot.restarts += 1;
    const delay = Math.min(60_000, 2000 * 2 ** Math.min(bot.restarts, 5));
    log.warn({ userId, code, signal, delay }, 'Bot exited — restarting');
    setTimeout(() => {
      if (!bot.stopping) startBot(userId);
    }, delay).unref();
  });

  waitUntilReady(userId, bot);
  return bot;
}

// Logs the user's WhatsApp out through their own bot, so this server also
// disappears from "Linked devices" on their phone. Returns 'unlinked', or
// 'not-running' when the bot was off (the session files are erased anyway,
// and WhatsApp drops a device that never comes back).
function unlinkWhatsApp(userId) {
  const bot = bots.get(Number(userId));
  if (!bot?.proc || !bot.ready) return Promise.resolve('not-running');
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: bot.port,
        path: '/api/whatsapp/logout',
        method: 'POST',
        timeout: 20_000,
        headers: { 'x-internal-auth': INTERNAL_SECRET, 'content-type': 'application/json' }
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200 ? 'unlinked' : 'failed');
      }
    );
    req.on('error', () => resolve('failed'));
    req.on('timeout', () => req.destroy());
    req.end('{}');
  });
}

function stopBot(userId) {
  const bot = bots.get(Number(userId));
  if (!bot) return Promise.resolve();
  bot.stopping = true;
  bot.ready = false;
  if (!bot.proc) {
    bots.delete(Number(userId));
    return Promise.resolve();
  }
  const proc = bot.proc;
  return new Promise((resolve) => {
    const timer = setTimeout(() => proc.kill('SIGKILL'), 8000);
    proc.once('exit', () => {
      clearTimeout(timer);
      bots.delete(Number(userId));
      resolve();
    });
    proc.kill('SIGTERM');
  });
}

// Bring back every user that has used the service before.
for (const user of listUsers()) {
  if (!fs.existsSync(botDir(user.id))) continue;
  if (canHaveBot(user)) startBot(user.id);
  else if (isSuperAdmin(user)) {
    log.warn({ userId: user.id, dir: botDir(user.id) }, 'Super admin has stored WhatsApp data; it is kept but not run');
  }
}

// ── HTTP app ─────────────────────────────────────────────────────────────

const app = express();
const server = http.createServer(app);
app.set('trust proxy', 1);
app.use(cookieParser(SESSION_SECRET));
const json = express.json({ limit: '100kb' });

function cookieOptions(req) {
  return {
    signed: true,
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/'
  };
}

function sessionUserFromCookieValue(value) {
  const id = Number(value);
  if (!id) return null;
  const user = getUserById(id);
  return user && !user.disabled ? user : null;
}

function currentUser(req) {
  return sessionUserFromCookieValue(req.signedCookies?.[COOKIE]);
}

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  req.user = user;
  next();
}

function requireSuperAdmin(req, res, next) {
  requireUser(req, res, () => {
    if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Super admin only' });
    next();
  });
}

// Small in-memory throttles against password guessing and signup spam.
function makeLimiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now - entry.start > windowMs) {
      hits.set(key, { start: now, count: 1 });
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  };
}
const loginLimited = makeLimiter(10, 60_000);
const signupLimited = makeLimiter(5, 60 * 60_000);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mePayload(user) {
  const googleEnabled = googleConfig().enabled;
  if (!user) return { authenticated: false, assistantName: ASSISTANT_NAME, signupEnabled: ALLOW_SIGNUP, googleEnabled };
  return {
    authenticated: true,
    googleEnabled,
    assistantName: ASSISTANT_NAME,
    signupEnabled: ALLOW_SIGNUP,
    user: publicUser(user),
    bot: isSuperAdmin(user) ? null : botStatus(user.id)
  };
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', bots: runningCount(), uptime: process.uptime() });
});

// ── Auth ──
const auth = express.Router();
auth.use(json);

auth.get('/me', (req, res) => res.json(mePayload(currentUser(req))));

auth.post('/signup', (req, res) => {
  if (!ALLOW_SIGNUP) return res.status(403).json({ error: 'Sign up is closed right now.' });
  if (signupLimited(req.ip)) return res.status(429).json({ error: 'Too many sign ups. Try again later.' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (password.length < 6 || password.length > 200) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  // The super admin's email is reserved even before that account exists, or
  // whoever signed up with it first would be promoted on the next start.
  if (email === ENV_ADMIN_EMAIL || getUserByEmail(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const accountType = req.body?.accountType === 'business' ? 'business' : 'personal';
  const user = createUser({ email, name, password, credit: FREE_CREDIT, accountType });
  touchLogin(user.id);
  res.cookie(COOKIE, String(user.id), cookieOptions(req));
  startBot(user.id);
  log.info({ userId: user.id }, 'New sign up');
  res.json(mePayload(getUserById(user.id)));
});

auth.post('/login', (req, res) => {
  if (loginLimited(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
  const user = getUserByEmail(String(req.body?.email || '').trim().toLowerCase());
  if (!user || !verifyPassword(String(req.body?.password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Wrong email or password.' });
  }
  if (user.disabled) return res.status(403).json({ error: 'This account is disabled. Please contact the admin.' });
  touchLogin(user.id);
  res.cookie(COOKIE, String(user.id), cookieOptions(req));
  startBot(user.id);
  res.json(mePayload(getUserById(user.id)));
});

auth.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
});

const googleLimiter = makeLimiter(30, 10 * 60_000);
auth.use(
  createGoogleAuth({
    cookieName: COOKIE,
    cookieOptions,
    currentUser,
    adminEmail: ENV_ADMIN_EMAIL,
    allowSignup: ALLOW_SIGNUP,
    freeCredit: FREE_CREDIT,
    limited: googleLimiter,
    log,
    onSignIn: (user) => {
      if (!isSuperAdmin(user)) startBot(user.id);
    }
  })
);

app.use('/api/auth', auth);

// ── Own account ──
const account = express.Router();
account.use(json, requireUser);

function calendarStatus(userId) {
  const c = getCalendarConnection(userId);
  if (!c) return { connected: false, available: googleConfig().enabled };
  return {
    connected: true,
    available: googleConfig().enabled,
    email: c.google_email,
    connectedAt: c.connected_at,
    lastSyncAt: c.last_sync_at,
    error: c.last_error
  };
}

function gmailStatus(userId) {
  const c = getGmailConnection(userId);
  return { connected: Boolean(c), available: googleConfig().enabled, email: c?.google_email || null };
}

account.get('/', (req, res) => {
  res.json({
    user: publicUser(req.user),
    business: getBusiness(req.user.id),
    calendar: calendarStatus(req.user.id),
    gmail: gmailStatus(req.user.id),
    googleEnabled: googleConfig().enabled,
    bot: botStatus(req.user.id),
    creditLog: getCreditLog(req.user.id, 20),
    usage: getUsage(req.user.id, 30)
  });
});

account.post('/password', (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  // An account created with Google has no password yet, so none to check.
  if (req.user.password_hash && !verifyPassword(current, req.user.password_hash)) return res.status(400).json({ error: 'Current password is wrong.' });
  if (next.length < 6 || next.length > 200) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  setUserPassword(req.user.id, next);
  res.json({ ok: true });
});

account.post('/restart-bot', async (req, res) => {
  if (isSuperAdmin(req.user)) return res.status(403).json({ error: NO_BOT_FOR_ADMIN });
  await stopBot(req.user.id);
  startBot(req.user.id);
  res.json({ ok: true, bot: botStatus(req.user.id) });
});

account.post('/type', (req, res) => {
  if (isSuperAdmin(req.user)) return res.status(400).json({ error: 'Super admin accounts have no account type.' });
  const accountType = String(req.body?.accountType || '');
  if (!ACCOUNT_TYPES.includes(accountType)) return res.status(400).json({ error: 'Choose personal or business.' });
  res.json({ user: publicUser(setAccountType(req.user.id, accountType)) });
});

account.get('/business', (req, res) => res.json({ business: getBusiness(req.user.id) }));

account.put('/business', (req, res) => {
  if (req.user.account_type !== 'business') return res.status(400).json({ error: 'Switch to a business account first.' });
  const { value, error } = validateBusiness(req.body || {}, { timezone: env.TIMEZONE });
  if (error) return res.status(400).json({ error });
  res.json({ business: saveBusiness(req.user.id, value) });
});

account.use(createGoogleAccountRoutes({ log }));

app.use('/api/account', account);

// ── Buying credit (bKash, Nagad, Rocket, bank; approved by a super admin) ──
const billing = express.Router();
billing.use(json, requireUser);
const topupLimited = makeLimiter(10, 60 * 60_000);

billing.get('/', (req, res) => {
  res.json({
    methods: listMethods(),
    packages: listPackages(),
    requests: listUserRequests(req.user.id),
    balance: publicUser(req.user).balance,
    pricing: { ...PRICING, pointsPerUsd: POINTS_PER_USD }
  });
});

billing.post('/requests', (req, res) => {
  if (isSuperAdmin(req.user)) return res.status(400).json({ error: 'Super admin accounts do not use credit.' });
  if (topupLimited(`u${req.user.id}`)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  const result = createTopupRequest(req.user.id, req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });
  log.info({ userId: req.user.id, requestId: result.request.id }, 'Top-up requested');
  res.status(201).json({ request: result.request });
});

billing.get('/qr/:id', (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method || !method.qr_file || (!method.enabled && !isSuperAdmin(req.user))) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=300');
  res.sendFile(path.join(QR_DIR, path.basename(method.qr_file)));
});

app.use('/api/billing', billing);

// The QR upload carries an image, so it gets a bigger body limit than the
// rest of the admin API (registered before the admin router's 100kb parser).
const QR_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
app.post('/api/admin/billing/methods/:id/qr', express.json({ limit: '2mb' }), requireSuperAdmin, (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.image || ''));
  if (!match) return res.status(400).json({ error: 'Upload a PNG, JPG or WebP image.' });
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > 1024 * 1024) return res.status(400).json({ error: 'The image must be 1 MB or smaller.' });
  fs.mkdirSync(QR_DIR, { recursive: true });
  const file = `method-${method.id}-${crypto.randomBytes(6).toString('hex')}.${QR_TYPES[match[1]]}`;
  fs.writeFileSync(path.join(QR_DIR, file), bytes);
  if (method.qr_file) fs.rmSync(path.join(QR_DIR, path.basename(method.qr_file)), { force: true });
  setMethodQr(method.id, file);
  res.json({ method: listMethods({ admin: true }).find((m) => m.id === method.id) });
});


// ── Super admin ──
const admin = express.Router();
admin.use(json, requireSuperAdmin);

const adminUser = (user) => ({
  ...publicUser(user),
  bot: botStatus(user.id),
  lastUsed: lastUsedOn(user.id),
  protected: isProtectedAccount(user, ENV_ADMIN_EMAIL)
});

admin.get('/users', (req, res) => {
  const users = listUsers().map(adminUser);
  // Credit and bot figures are about customers, not about super admins.
  const customers = users.filter((u) => !isSuperAdmin(u));
  const totals = customers.reduce(
    (t, u) => ({ credit: t.credit + u.credit, used: t.used + u.used }),
    { credit: 0, used: 0 }
  );
  res.json({
    users,
    totals: {
      users: customers.length,
      admins: users.length - customers.length,
      bots: runningCount(),
      maxBots: MAX_BOTS,
      pendingTopups: countPending(),
      ...totals
    }
  });
});

admin.get('/users/:id', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({
    user: adminUser(user),
    bot: botStatus(user.id),
    creditLog: getCreditLog(user.id, 50),
    usage: getUsage(user.id, 30)
  });
});

admin.post('/users/:id/role', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  const role = String(req.body?.role || '');
  const problem = roleChangeError({ actor: req.user, target: user, role, envAdminEmail: ENV_ADMIN_EMAIL });
  if (problem) return res.status(400).json({ error: problem });

  if (user.role !== role) {
    setUserRole(user.id, role);
    // A new super admin loses their bot at once; their data stays on disk and
    // is used again if they are made a normal user.
    if (role === 'superadmin') await stopBot(user.id);
    else if (fs.existsSync(botDir(user.id))) startBot(user.id);
    log.info({ userId: user.id, role, by: req.user.id }, 'Role changed');
  }
  res.json({ user: adminUser(getUserById(user.id)) });
});

admin.post('/users/:id/credit', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (isSuperAdmin(user)) return res.status(400).json({ error: 'Super admin accounts do not use credit.' });
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1000) {
    return res.status(400).json({ error: 'Amount must be a non-zero number up to 1000.' });
  }
  const note = String(req.body?.note || (amount > 0 ? 'Top-up by admin' : 'Removed by admin'));
  const updated = addCredit(user.id, amount, note, req.user.id);
  log.info({ userId: user.id, amount, by: req.user.id }, 'Credit changed');
  res.json({ user: adminUser(updated) });
});

admin.post('/users/:id/disable', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.id === req.user.id) return res.status(400).json({ error: 'You cannot disable your own account.' });
  if (isProtectedAccount(user, ENV_ADMIN_EMAIL)) {
    return res.status(400).json({ error: 'This super admin is set in the server .env and cannot be disabled.' });
  }
  const disabled = Boolean(req.body?.disabled);
  setUserDisabled(user.id, disabled);
  if (disabled) await stopBot(user.id);
  else if (fs.existsSync(botDir(user.id))) startBot(user.id);
  res.json({ user: adminUser(getUserById(user.id)), bot: botStatus(user.id) });
});

admin.post('/users/:id/restart-bot', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (isSuperAdmin(user)) return res.status(400).json({ error: NO_BOT_FOR_ADMIN });
  await stopBot(user.id);
  if (!user.disabled) startBot(user.id);
  res.json({ bot: botStatus(user.id) });
});


admin.post('/users/:id/delete', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  const problem = deletionError({ actor: req.user, target: user, envAdminEmail: ENV_ADMIN_EMAIL });
  if (problem) return res.status(400).json({ error: problem });
  if (String(req.body?.confirm || '').trim().toLowerCase() !== 'delete') {
    return res.status(400).json({ error: 'Type delete to confirm.' });
  }

  // Disabled first, so an open browser tab cannot start the bot again.
  setUserDisabled(user.id, true);
  const whatsapp = await unlinkWhatsApp(user.id);
  await stopBot(user.id);
  const tokens = [getCalendarConnection(user.id), getSheetsConnection(user.id), getGmailConnection(user.id)]
    .map((c) => c && (decryptSecret(c.refresh_token) || decryptSecret(c.access_token)))
    .filter(Boolean);
  await Promise.allSettled(tokens.map((token) => revokeToken(token)));
  deleteAccount({ userId: user.id, tenantsDir: TENANTS_DIR });
  log.info({ userId: user.id, by: req.user.id, whatsapp }, 'Account deleted');

  // A place is free: start anyone who was turned away because the server was full.
  for (const [id, bot] of bots) if (!bot.proc && bot.error) startBot(id);
  res.json({ ok: true, whatsapp });
});

admin.get('/stats', (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  res.json(adminStats(days));
});

admin.get('/billing', (req, res) => {
  res.json({
    methods: listMethods({ admin: true }),
    packages: listPackages({ admin: true }),
    requests: listRequests({ status: String(req.query.status || ''), limit: 200 }),
    pending: countPending(),
    pricing: { ...PRICING, pointsPerUsd: POINTS_PER_USD }
  });
});

admin.post('/billing/methods', (req, res) => {
  const { value, error } = validateMethod(req.body);
  if (error) return res.status(400).json({ error });
  res.status(201).json({ method: createMethod(value) });
});

admin.put('/billing/methods/:id', (req, res) => {
  if (!getMethod(Number(req.params.id))) return res.status(404).json({ error: 'Payment method not found' });
  const { value, error } = validateMethod(req.body);
  if (error) return res.status(400).json({ error });
  res.json({ method: updateMethod(Number(req.params.id), value) });
});

admin.delete('/billing/methods/:id', (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  if (method.qr_file) fs.rmSync(path.join(QR_DIR, path.basename(method.qr_file)), { force: true });
  deleteMethod(method.id);
  res.json({ ok: true });
});

admin.delete('/billing/methods/:id/qr', (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  if (method.qr_file) fs.rmSync(path.join(QR_DIR, path.basename(method.qr_file)), { force: true });
  setMethodQr(method.id, null);
  res.json({ ok: true });
});

admin.post('/billing/packages', (req, res) => {
  const { value, error } = validatePackage(req.body);
  if (error) return res.status(400).json({ error });
  res.status(201).json({ package: createPackage(value) });
});

admin.put('/billing/packages/:id', (req, res) => {
  if (!getPackage(Number(req.params.id))) return res.status(404).json({ error: 'Package not found' });
  const { value, error } = validatePackage(req.body);
  if (error) return res.status(400).json({ error });
  res.json({ package: updatePackage(Number(req.params.id), value) });
});

admin.delete('/billing/packages/:id', (req, res) => {
  if (!getPackage(Number(req.params.id))) return res.status(404).json({ error: 'Package not found' });
  deletePackage(Number(req.params.id));
  res.json({ ok: true });
});

admin.post('/billing/requests/:id/:action(approve|reject)', (req, res) => {
  const approve = req.params.action === 'approve';
  const note = String(req.body?.note || '');
  if (!approve && !note.trim()) return res.status(400).json({ error: 'Write a short reason so the user knows why.' });
  const result = reviewRequest(Number(req.params.id), { approve, adminId: req.user.id, note });
  if (result.error) return res.status(400).json({ error: result.error });
  log.info({ requestId: result.request.id, status: result.request.status, by: req.user.id }, 'Top-up reviewed');
  res.json({ request: result.request });
});

app.use('/api/admin', admin);

// ── Forward everything else to the user's own bot ──
const proxy = httpProxy.createProxyServer({ xfwd: true });
proxy.on('error', (err, req, res) => {
  log.warn({ err: err.message, url: req.url }, 'Proxy error');
  if (res && typeof res.writeHead === 'function' && !res.headersSent) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Your assistant is starting. Please try again in a few seconds.' }));
  } else if (res?.destroy) {
    res.destroy();
  }
});

function forward(req, res) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  if (isSuperAdmin(user)) return res.status(403).json({ error: NO_BOT_FOR_ADMIN });
  const bot = startBot(user.id);
  if (!bot.proc) return res.status(503).json({ error: bot.error || 'Your assistant is not running.' });
  if (!bot.ready) return res.status(503).json({ error: 'Your assistant is starting. Please try again in a few seconds.' });
  req.url = req.originalUrl;
  proxy.web(req, res, { target: `http://127.0.0.1:${bot.port}`, headers: { 'x-internal-auth': INTERNAL_SECRET } });
}

app.use('/api', forward);
app.use('/socket.io', forward);

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/socket.io')) return socket.destroy();
  try {
    const raw = cookie.parse(req.headers.cookie || '')[COOKIE];
    const id = raw ? cookieParser.signedCookie(raw, SESSION_SECRET) : null;
    const user = sessionUserFromCookieValue(id);
    const bot = canHaveBot(user) ? bots.get(user.id) : null;
    if (!bot?.proc || !bot.ready) return socket.destroy();
    proxy.ws(req, socket, head, { target: `http://127.0.0.1:${bot.port}`, headers: { 'x-internal-auth': INTERNAL_SECRET } });
  } catch {
    socket.destroy();
  }
});

// ── Dashboard ──
mountFrontend(app, rootDir, env);

app.use((err, req, res, next) => {
  log.error({ err: err.message }, 'Unhandled gateway error');
  res.status(500).json({ error: 'Internal server error' });
});

server.listen(PORT, '0.0.0.0', () => {
  log.info({ port: PORT, maxBots: MAX_BOTS, freeCredit: FREE_CREDIT }, 'Sheuli gateway listening');
});

async function shutdown(signal) {
  log.info({ signal }, 'Shutting down gateway and all bots');
  await Promise.all([...bots.keys()].map((id) => stopBot(id)));
  closeMasterDb();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
