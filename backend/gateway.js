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
  getBusinessMembership,
  listBusinessMembers,
  addBusinessMember,
  removeBusinessMember,
  saveBusiness,
  getGmailConnection,
  getCalendarConnection,
  getSheetsConnection
} from './master.js';
import { deletionError, deleteAccount, lastUsedOn, purgeDeleted } from './accountDeletion.js';
import { decryptSecret, resolveSessionSecret } from './secrets.js';
import {
  sessionValue,
  userFromSession,
  endAllSessions,
  cleanId,
  normalIp,
  recordAuthEvent,
  listAuthEvents,
  relatedAccounts,
  settleTrial,
  grantTrial,
  setTrialStatus,
  markEmailVerified,
  backfillEmailKeys,
  createAuthToken,
  purgeAuthTokens,
  createLimiter,
  logAdminAction,
  listAdminActions,
  listAlerts,
  countUnseenAlerts,
  markAlertsSeen,
  trialRules,
  setSignupOrigin
} from './security.js';
import { createAuthFlows, sendVerification, passwordProblem, appUrl, RESET_TTL_MS } from './authFlows.js';
import { createAlerter, createCrashCounter, alertChannels } from './alerts.js';
import { mailConfig } from './mailer.js';
import { googleConfig, revokeToken } from './google.js';
import { createGoogleAuth, createGoogleAccountRoutes } from './googleAuth.js';
import { validateBusiness } from './business.js';
import { mountFrontend } from './frontend.js';
import { mountWidget } from './widgetGateway.js';
import { startMysqlSync } from './mysqlSync.js';
import { purgeBusinessData } from './businessRemoval.js';
import { getBusinessOwnerBySlug, slugTaken, deleteBusiness } from './master.js';
import { mountMeta, connectEnvPage } from './meta/gatewayRoutes.js';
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
// Never a published default: see secrets.js#resolveSessionSecret. Resolved
// before any bot starts, so every bot gets the same value.
const SESSION_SECRET = resolveSessionSecret({ env, dir: path.join(STORAGE_DIR, 'master'), log });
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
backfillEmailKeys();
purgeAuthTokens();
setInterval(purgeAuthTokens, 24 * 60 * 60_000).unref();

// Telegram / email alerts to the super admin (alerts.js).
const alert = createAlerter({ env, log });
const crashes = createCrashCounter({ limit: 3, windowMs: 10 * 60_000 });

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
    createUser({ email, name: 'Super Admin', password, role: 'superadmin', emailVerified: true, trialStatus: 'none' });
    log.info({ email }, 'Seeded super admin');
    return;
  }
  if (!isSuperAdmin(user)) {
    setUserRole(user.id, 'superadmin');
    log.info({ email }, 'Promoted existing user to super admin');
  }
  if (user.disabled) setUserDisabled(user.id, false);
  if (!user.email_verified) markEmailVerified(user.id);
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
    MYSQL_PASSWORD,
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
  if (bot.proc && !bot.stopping && !bot.ready) {
    const account = getUserById(userId);
    alert({
      key: `slow:${userId}`,
      kind: 'bot_slow',
      title: `Bot of ${account?.email || `user ${userId}`} did not start`,
      body: `It is still not answering 60 seconds after starting (user #${userId}). It keeps running; check the server logs or restart it from the admin panel.`,
      userId
    });
  }
}

// The only place a bot is ever spawned, so the role check here covers sign up,
// log in, restarts and boot.
function startBot(userId) {
  userId = Number(userId);
  const account = getUserById(userId);
  const membership = getBusinessMembership(userId);
  if (membership && membership.role !== 'owner') {
    return { proc: null, port: botPort(userId), ready: false, stopping: false, restarts: 0, error: 'Team members use their business workspace.' };
  }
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
    if (crashes.crashed(userId)) {
      const account = getUserById(userId);
      alert({
        key: `crash:${userId}`,
        kind: 'bot_crash',
        title: `Bot of ${account?.email || `user ${userId}`} keeps crashing`,
        body: `It stopped ${crashes.count(userId)} times in 10 minutes (last exit code ${code ?? '-'}, signal ${signal || '-'}). Sheuli keeps restarting it, waiting longer each time. User #${userId}.`,
        userId
      });
    }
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
app.disable('x-powered-by');
app.use(cookieParser(SESSION_SECRET));
const json = express.json({ limit: '100kb' });

// HTTPS: behind nginx with a certificate, FORCE_HTTPS=true sends plain HTTP
// visitors to https, and browsers are told to stay on https (HSTS).
const FORCE_HTTPS = env.FORCE_HTTPS === 'true';
const isLocalHost = (host) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(host || ''));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), geolocation=(), payment=()',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  else if (FORCE_HTTPS && !isLocalHost(req.get('host')) && req.path !== '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    return res.redirect(301, `https://${req.get('host')}${req.originalUrl}`);
  }
  next();
});

// Every browser gets a long-lived random id (also kept in localStorage by
// the dashboard). Together with the network and a browser fingerprint it
// stops one person from taking the free trial again and again.
const DEVICE_COOKIE = 'aih_did';
function deviceCookieOptions(req) {
  return { signed: true, httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 2 * 365 * 24 * 60 * 60 * 1000, path: '/' };
}
function originOf(req) {
  const cookieId = cleanId(req.signedCookies?.[DEVICE_COOKIE]);
  const savedId = cleanId(req.get('x-device-id'));
  const device = cookieId || savedId;
  return {
    ip: normalIp(req.ip),
    device,
    deviceAlt: savedId && savedId !== device ? savedId : '',
    fp: cleanId(req.get('x-device-fp')),
    userAgent: req.get('user-agent') || ''
  };
}
app.use('/api/auth', (req, res, next) => {
  if (!cleanId(req.signedCookies?.[DEVICE_COOKIE])) {
    const id = cleanId(req.get('x-device-id')) || crypto.randomBytes(18).toString('base64url');
    res.cookie(DEVICE_COOKIE, id, deviceCookieOptions(req));
    req.signedCookies = { ...(req.signedCookies || {}), [DEVICE_COOKIE]: id };
  }
  next();
});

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

function currentUser(req) {
  return userFromSession(req.signedCookies?.[COOKIE]);
}

function issueSession(res, req, user) {
  res.cookie(COOKIE, sessionValue(user), cookieOptions(req));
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

// In-memory throttles against password guessing and sign up spam: per
// network, per device and per account (security.js#createLimiter).
const makeLimiter = createLimiter;
const loginLimited = makeLimiter(10, 60_000);
const loginFailsByEmail = makeLimiter(5, 15 * 60_000);
const loginFailsByDevice = makeLimiter(15, 15 * 60_000);
const signupLimited = makeLimiter(5, 60 * 60_000);
const signupByDevice = makeLimiter(3, 24 * 60 * 60_000);
const MAIL_ON = () => mailConfig(env).enabled;

// After sign up (or when the email is confirmed): the free trial, unless this
// person, device or network already had one. Never throws.
function settleFreeTrial(user, req) {
  try {
    const settled = settleTrial(user, { amountUsd: FREE_CREDIT, origin: originOf(req), env });
    if (settled?.trial_status === 'blocked') log.info({ userId: user.id, reason: settled.trial_reason }, 'Free trial not given');
    return settled;
  } catch (err) {
    log.warn({ err: err.message, userId: user?.id }, 'Free trial check failed');
    return user;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mePayload(user) {
  const googleEnabled = googleConfig().enabled;
  const emailEnabled = MAIL_ON();
  if (!user) return { authenticated: false, assistantName: ASSISTANT_NAME, signupEnabled: ALLOW_SIGNUP, googleEnabled, emailEnabled };
  return {
    authenticated: true,
    googleEnabled,
    emailEnabled,
    freePoints: Math.round(FREE_CREDIT * POINTS_PER_USD),
    assistantName: ASSISTANT_NAME,
    signupEnabled: ALLOW_SIGNUP,
    user: publicUser(user),
    currency: (user.account_type === 'business' && getBusiness(user.id)?.currency) || 'BDT',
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

auth.post('/signup', async (req, res) => {
  if (!ALLOW_SIGNUP) return res.status(403).json({ error: 'Sign up is closed right now.' });
  const origin = originOf(req);
  if (signupLimited(req.ip) || signupByDevice(origin.device)) return res.status(429).json({ error: 'Too many sign ups. Try again later.' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Please enter a valid email.' });
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem });
  // The super admin's email is reserved even before that account exists, or
  // whoever signed up with it first would be promoted on the next start.
  if (email === ENV_ADMIN_EMAIL || getUserByEmail(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const accountType = req.body?.accountType === 'business' ? 'business' : 'personal';
  // No credit yet: the free trial comes with the email check (or at once when
  // this server cannot send email), and only if it was not used before.
  let user = createUser({
    email,
    name,
    password,
    credit: 0,
    accountType,
    emailVerified: false,
    trialStatus: 'pending',
    signup: { ip: origin.ip, device: origin.device || origin.deviceAlt, fp: origin.fp }
  });
  recordAuthEvent({ userId: user.id, email, kind: 'signup', origin });
  touchLogin(user.id);
  issueSession(res, req, user);
  if (MAIL_ON()) {
    const sent = await sendVerification(user, req, { env, language: req.body?.lang, log });
    if (!sent) user = settleFreeTrial(user, req);
  } else {
    user = settleFreeTrial(user, req);
  }
  startBot(user.id);
  log.info({ userId: user.id, trial: getUserById(user.id).trial_status }, 'New sign up');
  res.json(mePayload(getUserById(user.id)));
});

auth.post('/login', (req, res) => {
  const origin = originOf(req);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
  if (loginLimited(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
  // Many wrong passwords for one account (from anywhere) or from one device
  // lock that account / device for 15 minutes.
  if (loginFailsByEmail.blocked(email) || loginFailsByDevice.blocked(origin.device)) {
    return res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes, or reset your password.' });
  }
  const user = getUserByEmail(email);
  if (!user || !verifyPassword(String(req.body?.password || ''), user.password_hash)) {
    loginFailsByEmail(email);
    loginFailsByDevice(origin.device);
    if (user) recordAuthEvent({ userId: user.id, email, kind: 'login_failed', origin });
    return res.status(401).json({ error: 'Wrong email or password.' });
  }
  if (user.disabled) return res.status(403).json({ error: 'This account is disabled. Please contact the admin.' });
  loginFailsByEmail.reset(email);
  recordAuthEvent({ userId: user.id, email, kind: 'login', origin });
  touchLogin(user.id);
  issueSession(res, req, user);
  startBot(user.id);
  res.json(mePayload(getUserById(user.id)));
});

auth.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
});

auth.use(
  createAuthFlows({
    env,
    log,
    currentUser,
    issueSession,
    originOf,
    onVerified: (user, req) => settleFreeTrial(user, req)
  })
);

const googleLimiter = makeLimiter(30, 10 * 60_000);
auth.use(
  createGoogleAuth({
    cookieName: COOKIE,
    cookieOptions,
    currentUser,
    sessionValue,
    adminEmail: ENV_ADMIN_EMAIL,
    allowSignup: ALLOW_SIGNUP,
    // The gateway gives the free trial itself (settleFreeTrial).
    freeCredit: 0,
    limited: googleLimiter,
    log,
    onSignIn: (user, created, req) => {
      const origin = originOf(req);
      // Google has already confirmed this email.
      let account = user.email_verified ? user : markEmailVerified(user.id);
      if (created) {
        setSignupOrigin(account.id, origin);
        account = settleFreeTrial(getUserById(account.id), req);
      }
      recordAuthEvent({ userId: account.id, email: account.email, kind: created ? 'signup_google' : 'login_google', origin });
      if (!isSuperAdmin(account)) startBot(account.id);
      return account;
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
  const problem = passwordProblem(next);
  if (problem) return res.status(400).json({ error: problem.replace('Password', 'New password') });
  setUserPassword(req.user.id, next);
  // Every other device is logged out; this one gets a fresh session.
  const user = endAllSessions(req.user.id);
  issueSession(res, req, user);
  recordAuthEvent({ userId: user.id, email: user.email, kind: 'password_changed', origin: originOf(req) });
  res.json({ ok: true });
});

// "Log out on all devices": also this one.
account.post('/logout-all', (req, res) => {
  endAllSessions(req.user.id);
  recordAuthEvent({ userId: req.user.id, email: req.user.email, kind: 'logout_all', origin: originOf(req) });
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
});

account.get('/security', (req, res) => {
  res.json({
    events: listAuthEvents(req.user.id, 15).map(({ kind, ip, userAgent, createdAt }) => ({ kind, ip, userAgent, createdAt })),
    emailVerified: Boolean(req.user.email_verified),
    emailEnabled: MAIL_ON()
  });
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

account.get('/team', (req, res) => {
  if (req.user.account_type !== 'business') return res.status(403).json({ error: 'Business accounts only.' });
  res.json({ members: listBusinessMembers(req.user.id) });
});
account.post('/team', async (req, res) => {
  if (req.user.account_type !== 'business') return res.status(403).json({ error: 'Business accounts only.' });
  const result = addBusinessMember(req.user.id, String(req.body?.email || '').trim().toLowerCase(), String(req.body?.role || 'agent'));
  if (result.error) return res.status(400).json({ error: result.error });
  await stopBot(result.member.id);
  res.status(201).json(result);
});
account.delete('/team/:memberId', (req, res) => {
  if (req.user.account_type !== 'business') return res.status(403).json({ error: 'Business accounts only.' });
  if (!removeBusinessMember(req.user.id, Number(req.params.memberId))) return res.status(404).json({ error: 'Team member not found.' });
  startBot(Number(req.params.memberId));
  res.json({ ok: true });
});

account.put('/business', (req, res) => {
  if (req.user.account_type !== 'business') return res.status(400).json({ error: 'Switch to a business account first.' });
  const { value, error } = validateBusiness(req.body || {}, { timezone: env.TIMEZONE });
  if (error) return res.status(400).json({ error });
  if (slugTaken(value.slug, req.user.id)) return res.status(409).json({ error: 'This page link is taken. Choose another.' });
  res.json({ business: saveBusiness(req.user.id, value) });
});

// Erases the business and turns the account back into a personal one.
account.post('/business/delete', async (req, res) => {
  if (req.user.account_type !== 'business') return res.status(400).json({ error: 'Switch to a business account first.' });
  if (String(req.body?.confirm || '').trim().toLowerCase() !== 'delete') return res.status(400).json({ error: 'Type delete to confirm.' });
  const userId = req.user.id;
  // Stopped first, so nothing is writing while the data goes.
  await stopBot(userId);
  try {
    // A shared Google grant stays while Calendar still uses it.
    if (!getCalendarConnection(userId)) {
      const tokens = [getSheetsConnection(userId), getGmailConnection(userId)]
        .map((c) => c && (decryptSecret(c.refresh_token) || decryptSecret(c.access_token)))
        .filter(Boolean);
      await Promise.allSettled(tokens.map((token) => revokeToken(token)));
    }
    purgeBusinessData(botDir(userId));
    deleteBusiness(userId);
    setAccountType(userId, 'personal');
    log.info({ userId }, 'Business deleted by its owner');
  } finally {
    startBot(userId);
  }
  res.json({ user: publicUser(getUserById(userId)) });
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
  audit(req, 'payment_method_qr', null, { methodId: method.id, label: method.label || method.kind });
  res.json({ method: listMethods({ admin: true }).find((m) => m.id === method.id) });
});


// ── Super admin ──
const admin = express.Router();
admin.use(json, requireSuperAdmin);

// Every change a super admin makes is written to the action log.
function audit(req, action, target = null, detail = {}) {
  try {
    logAdminAction({ admin: req.user, action, target, detail, ip: req.ip });
  } catch (err) {
    log.warn({ err: err.message, action }, 'Admin action not logged');
  }
}

const adminUser = (user) => ({
  ...publicUser(user),
  bot: botStatus(user.id),
  lastUsed: lastUsedOn(user.id),
  protected: isProtectedAccount(user, ENV_ADMIN_EMAIL),
  signupIp: user.signup_ip || null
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
      unseenAlerts: countUnseenAlerts(),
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
    usage: getUsage(user.id, 30),
    security: {
      signup: { ip: user.signup_ip, device: user.signup_device, fp: user.signup_fp },
      events: listAuthEvents(user.id, 40),
      related: relatedAccounts(user.id),
      actions: listAdminActions({ userId: user.id, limit: 30 })
    }
  });
});

// Gives the free trial by hand (e.g. two real people on one network).
admin.post('/users/:id/trial', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (isSuperAdmin(user)) return res.status(400).json({ error: 'Super admin accounts do not use credit.' });
  if (user.trial_status === 'granted' || user.trial_status === 'legacy') return res.status(400).json({ error: 'This account already had the free trial.' });
  grantTrial(user.id, FREE_CREDIT, { note: 'Free trial given by admin', byUserId: req.user.id });
  audit(req, 'trial_granted', user, { points: Math.round(FREE_CREDIT * POINTS_PER_USD), was: user.trial_reason || user.trial_status });
  res.json({ user: adminUser(getUserById(user.id)) });
});

admin.post('/users/:id/trial-block', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.trial_status !== 'pending') return res.status(400).json({ error: 'Only a trial that is still waiting can be stopped.' });
  setTrialStatus(user.id, 'blocked', 'admin');
  audit(req, 'trial_blocked', user);
  res.json({ user: adminUser(getUserById(user.id)) });
});

admin.post('/users/:id/verify-email', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.email_verified) return res.json({ user: adminUser(user) });
  let updated = markEmailVerified(user.id);
  if (updated.trial_status === 'pending') updated = settleTrial(updated, { amountUsd: FREE_CREDIT, origin: { ip: updated.signup_ip, device: updated.signup_device, fp: updated.signup_fp }, env });
  audit(req, 'email_verified', user);
  res.json({ user: adminUser(getUserById(user.id)) });
});

admin.post('/users/:id/logout-all', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.id === req.user.id) return res.status(400).json({ error: 'Use “Log out on all devices” in your own account.' });
  endAllSessions(user.id);
  audit(req, 'logout_all', user);
  res.json({ ok: true });
});

// A reset link to send by hand (WhatsApp, phone…) when email is not set up.
admin.post('/users/:id/reset-link', (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (isProtectedAccount(user, ENV_ADMIN_EMAIL) && user.id !== req.user.id) return res.status(400).json({ error: 'This super admin is set in the server .env.' });
  const token = createAuthToken(user.id, 'reset', RESET_TTL_MS);
  audit(req, 'reset_link', user);
  res.json({ url: `${appUrl(req, env)}/reset-password?token=${encodeURIComponent(token)}`, expiresInMinutes: RESET_TTL_MS / 60_000 });
});

admin.get('/actions', (req, res) => {
  res.json({
    actions: listAdminActions({
      limit: Number(req.query.limit) || 100,
      before: Number(req.query.before) || 0,
      action: String(req.query.action || '').slice(0, 40),
      q: String(req.query.q || '').trim().slice(0, 80)
    })
  });
});

admin.get('/alerts', (req, res) => {
  const channels = alertChannels(env);
  res.json({
    alerts: listAlerts(100),
    unseen: countUnseenAlerts(),
    channels: { telegram: channels.telegram, email: channels.email },
    mail: { enabled: MAIL_ON() },
    trial: { ...trialRules(env), points: Math.round(FREE_CREDIT * POINTS_PER_USD) },
    https: { forced: FORCE_HTTPS, secure: req.secure }
  });
});

admin.post('/alerts/seen', (req, res) => {
  markAlertsSeen();
  res.json({ ok: true });
});

admin.post('/alerts/test', async (req, res) => {
  const delivered = await alert({ key: `test:${Date.now()}`, kind: 'test', title: 'Test alert', body: `Sent by ${req.user.email} from the admin panel.` });
  res.json({ delivered });
});

admin.post('/users/:id/role', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  const role = String(req.body?.role || '');
  const problem = roleChangeError({ actor: req.user, target: user, role, envAdminEmail: ENV_ADMIN_EMAIL });
  if (problem) return res.status(400).json({ error: problem });

  if (user.role !== role) {
    setUserRole(user.id, role);
    audit(req, 'role_changed', user, { from: user.role, to: role });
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
  audit(req, amount > 0 ? 'credit_added' : 'credit_removed', user, { points: Math.round(amount * POINTS_PER_USD), note });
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
  audit(req, disabled ? 'account_disabled' : 'account_enabled', user);
  if (disabled) await stopBot(user.id);
  else if (fs.existsSync(botDir(user.id))) startBot(user.id);
  res.json({ user: adminUser(getUserById(user.id)), bot: botStatus(user.id) });
});

admin.post('/users/:id/restart-bot', async (req, res) => {
  const user = getUserById(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (isSuperAdmin(user)) return res.status(400).json({ error: NO_BOT_FOR_ADMIN });
  await stopBot(user.id);
  crashes.clear(user.id);
  if (!user.disabled) startBot(user.id);
  audit(req, 'bot_restarted', user);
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
  audit(req, 'account_deleted', user, { points: Math.round((user.credit_usd - user.used_usd) * POINTS_PER_USD) });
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
  const method = createMethod(value);
  audit(req, 'payment_method_added', null, { methodId: method.id, kind: value.kind, number: value.account_number ?? value.accountNumber });
  res.status(201).json({ method });
});

admin.put('/billing/methods/:id', (req, res) => {
  if (!getMethod(Number(req.params.id))) return res.status(404).json({ error: 'Payment method not found' });
  const { value, error } = validateMethod(req.body);
  if (error) return res.status(400).json({ error });
  audit(req, 'payment_method_changed', null, { methodId: Number(req.params.id), kind: value.kind, number: value.account_number ?? value.accountNumber });
  res.json({ method: updateMethod(Number(req.params.id), value) });
});

admin.delete('/billing/methods/:id', (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  if (method.qr_file) fs.rmSync(path.join(QR_DIR, path.basename(method.qr_file)), { force: true });
  deleteMethod(method.id);
  audit(req, 'payment_method_deleted', null, { methodId: method.id, label: method.label || method.kind });
  res.json({ ok: true });
});

admin.delete('/billing/methods/:id/qr', (req, res) => {
  const method = getMethod(Number(req.params.id));
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  if (method.qr_file) fs.rmSync(path.join(QR_DIR, path.basename(method.qr_file)), { force: true });
  setMethodQr(method.id, null);
  audit(req, 'payment_method_qr_removed', null, { methodId: method.id });
  res.json({ ok: true });
});

admin.post('/billing/packages', (req, res) => {
  const { value, error } = validatePackage(req.body);
  if (error) return res.status(400).json({ error });
  const pkg = createPackage(value);
  audit(req, 'package_added', null, { packageId: pkg.id, priceBdt: pkg.priceBdt, points: Math.round((pkg.creditUsd || 0) * POINTS_PER_USD) });
  res.status(201).json({ package: pkg });
});

admin.put('/billing/packages/:id', (req, res) => {
  if (!getPackage(Number(req.params.id))) return res.status(404).json({ error: 'Package not found' });
  const { value, error } = validatePackage(req.body);
  if (error) return res.status(400).json({ error });
  const pkg = updatePackage(Number(req.params.id), value);
  audit(req, 'package_changed', null, { packageId: pkg.id, priceBdt: pkg.priceBdt, points: Math.round((pkg.creditUsd || 0) * POINTS_PER_USD) });
  res.json({ package: pkg });
});

admin.delete('/billing/packages/:id', (req, res) => {
  if (!getPackage(Number(req.params.id))) return res.status(404).json({ error: 'Package not found' });
  deletePackage(Number(req.params.id));
  audit(req, 'package_deleted', null, { packageId: Number(req.params.id) });
  res.json({ ok: true });
});

admin.post('/billing/requests/:id/:action(approve|reject)', (req, res) => {
  const approve = req.params.action === 'approve';
  const note = String(req.body?.note || '');
  if (!approve && !note.trim()) return res.status(400).json({ error: 'Write a short reason so the user knows why.' });
  const result = reviewRequest(Number(req.params.id), { approve, adminId: req.user.id, note });
  if (result.error) return res.status(400).json({ error: result.error });
  const buyer = getUserById(result.request.userId ?? result.request.user_id);
  audit(req, approve ? 'topup_approved' : 'topup_rejected', buyer || null, {
    requestId: result.request.id,
    trxId: result.request.trxId ?? result.request.trx_id,
    priceBdt: result.request.priceBdt ?? result.request.price_bdt,
    points: result.request.points,
    note
  });
  log.info({ requestId: result.request.id, status: result.request.status, by: req.user.id }, 'Top-up reviewed');
  res.json({ request: result.request });
});

app.use('/api/admin', admin);

// ── Forward everything else to the user's own bot ──
const proxy = httpProxy.createProxyServer({ xfwd: true });
// ── Messenger and Instagram (Meta) ──
// A JSON call to one user's bot, starting it if needed (webhooks can arrive
// while it is stopped).
async function sendToBot(userId, method, pathname, payload) {
  let bot = startBot(userId);
  for (let i = 0; i < 40 && bot.proc && !bot.ready; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    bot = bots.get(Number(userId)) || bot;
  }
  if (!bot.proc || !bot.ready) throw new Error(bot.error || 'Bot is not running');
  const body = JSON.stringify(payload || {});
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: bot.port,
        path: pathname,
        method,
        timeout: 15_000,
        headers: { 'x-internal-auth': INTERNAL_SECRET, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      },
      (res) => {
        res.resume();
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.statusCode);
        else reject(new Error(`Bot answered ${res.statusCode}`));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Bot did not answer in time')));
    req.end(body);
  });
}

mountMeta(app, {
  requireUser,
  currentUser,
  canHaveBot,
  sendToBot,
  publicUrl: (req) => appUrl(req, env),
  stateSecret: SESSION_SECRET,
  log,
  env
});
connectEnvPage({ env, getUserByEmail, log }).catch((err) => log.warn({ err: err?.message || String(err) }, 'Could not connect the page from META_PAGE_ACCESS_TOKEN'));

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
  // Only the gateway itself talks to these bot routes.
  if (req.originalUrl.startsWith('/api/meta-internal')) return res.status(404).json({ error: 'Not found' });
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  if (isSuperAdmin(user)) return res.status(403).json({ error: NO_BOT_FOR_ADMIN });
  const membership = getBusinessMembership(user.id);
  const workspaceId = membership?.ownerUserId || user.id;
  const role = membership?.role || 'owner';
  const path = req.originalUrl.split('?')[0];
  if (role === 'viewer' && req.method !== 'GET') return res.status(403).json({ error: 'Your team role is read-only.' });
  if (role === 'agent' && !['/api/chats', '/api/handoff', '/api/status', '/api/drafts'].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return res.status(403).json({ error: 'Your team role cannot access this area.' });
  }
  if (role === 'viewer' && !['/api/chats', '/api/status'].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return res.status(403).json({ error: 'Your team role cannot access this area.' });
  }
  const bot = startBot(workspaceId);
  if (!bot.proc) return res.status(503).json({ error: bot.error || 'Your assistant is not running.' });
  if (!bot.ready) return res.status(503).json({ error: 'Your assistant is starting. Please try again in a few seconds.' });
  req.url = req.originalUrl;
  proxy.web(req, res, { target: `http://127.0.0.1:${bot.port}`, headers: { 'x-internal-auth': INTERNAL_SECRET, 'x-team-user-id': String(user.id), 'x-team-role': role } });
}

app.use('/api', forward);
mountWidget(app, { botFor: (id) => bots.get(id), proxy });
app.use('/socket.io', forward);

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/socket.io')) return socket.destroy();
  try {
    const raw = cookie.parse(req.headers.cookie || '')[COOKIE];
    const value = raw ? cookieParser.signedCookie(raw, SESSION_SECRET) : null;
    const user = value ? userFromSession(value) : null;
    const member = user && getBusinessMembership(user.id);
    const workspaceId = member?.ownerUserId || user?.id;
    const bot = canHaveBot(user) ? bots.get(workspaceId) : null;
    if (!bot?.proc || !bot.ready) return socket.destroy();
    proxy.ws(req, socket, head, { target: `http://127.0.0.1:${bot.port}`, headers: { 'x-internal-auth': INTERNAL_SECRET, 'x-team-user-id': String(user.id), 'x-team-role': member?.role || 'owner' } });
  } catch {
    socket.destroy();
  }
});

// A business's public chat page; its own bot draws it.
app.get('/c/:slug', (req, res, next) => {
  const slug = String(req.params.slug).toLowerCase();
  const userId = getBusinessOwnerBySlug(slug);
  if (!userId) return next();
  const bot = bots.get(userId);
  if (!bot?.proc || !bot.ready) return res.status(503).type('text/plain').send('Chat is not available right now.');
  delete req.headers.cookie;
  delete req.headers.authorization;
  delete req.headers['x-internal-auth'];
  delete req.headers['x-forwarded-host'];
  req.url = '/widget/page';
  return proxy.web(req, res, { target: `http://127.0.0.1:${bot.port}` });
});

// ── Dashboard ──
mountFrontend(app, rootDir, env);

app.use((err, req, res, next) => {
  log.error({ err: err.message }, 'Unhandled gateway error');
  res.status(500).json({ error: 'Internal server error' });
});

server.listen(PORT, '0.0.0.0', () => {
  log.info({ port: PORT, maxBots: MAX_BOTS, freeCredit: FREE_CREDIT }, 'Sheuli gateway listening');
  // Off unless MYSQL_HOST is set.
  startMysqlSync({ env, tenantsDir: TENANTS_DIR, log });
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
