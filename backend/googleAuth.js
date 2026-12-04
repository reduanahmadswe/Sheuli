// Gateway routes for "Continue with Google", linking Google to an existing
// account, and connecting Google Calendar. All three use one OAuth callback.
// Written as factories so tests can run them without starting the gateway
// (tests/googleAuth.test.mjs).
import express from 'express';
import {
  getUserById,
  getUserByEmail,
  getUserByGoogleId,
  createUser,
  linkGoogle,
  unlinkGoogle,
  touchLogin,
  saveCalendarConnection,
  getCalendarConnection,
  deleteCalendarConnection,
  saveSheetsConnection,
  getSheetsConnection,
  deleteSheetsConnection,
  saveGmailConnection,
  getGmailConnection,
  deleteGmailConnection
} from './master.js';
import {
  googleConfig,
  pkcePair,
  randomState,
  buildAuthUrl,
  exchangeCode,
  fetchUserInfo,
  revokeToken,
  LOGIN_SCOPES,
  CALENDAR_SCOPES,
  SHEETS_SCOPES,
  SHEETS_ORDER_SCOPES,
  SHEETS_READ_SCOPE,
  SHEETS_WRITE_SCOPE,
  GMAIL_SCOPES,
  GMAIL_READ_SCOPE,
  GMAIL_SEND_SCOPE,
  CALLBACK_PATH
} from './google.js';
import { encryptSecret, decryptSecret } from './secrets.js';
import { isSuperAdmin } from './roles.js';

const STATE_COOKIE = 'aih_oauth';
const STATE_TTL_MS = 10 * 60 * 1000;
const INTENTS = ['login', 'signup', 'link', 'calendar', 'sheets', 'sheets_orders', 'gmail'];
const isSheets = (intent) => intent === 'sheets' || intent === 'sheets_orders';
// These act on the account that is signed in, never sign anyone in.
const needsSession = (intent) => intent === 'link' || intent === 'calendar' || intent === 'gmail' || isSheets(intent);
const isOffline = (intent) => intent === 'calendar' || intent === 'gmail' || isSheets(intent);
const scopesFor = (intent) =>
  ({ calendar: CALENDAR_SCOPES, sheets: SHEETS_SCOPES, sheets_orders: SHEETS_ORDER_SCOPES, gmail: GMAIL_SCOPES })[intent] || LOGIN_SCOPES;

// Revoking one token ends the whole grant for that Google account, so it is
// only done when no other connection of this user relies on it.
async function revokeUnlessShared(connection, others, env) {
  if (others.some((other) => other && other.google_email === connection.google_email)) return;
  await revokeToken(decryptSecret(connection.refresh_token, env) || decryptSecret(connection.access_token, env));
}

// Decides what a verified Google profile means for sign in / sign up. An
// existing password account is never linked just because the email matches:
// its owner logs in with the password and links it from Account.
export function resolveGoogleSignIn({ profile, intent, accountType, adminEmail = '', allowSignup = true, freeCredit = 0 }) {
  if (!profile.email || !profile.emailVerified) return { error: 'email_unverified' };

  const linked = getUserByGoogleId(profile.id);
  if (linked) return linked.disabled ? { error: 'disabled' } : { user: linked, created: false };

  const sameEmail = getUserByEmail(profile.email);
  if (sameEmail) {
    if (sameEmail.disabled) return { error: 'disabled' };
    if (sameEmail.google_id) return { error: 'other_google' };
    if (sameEmail.password_hash) return { error: 'link_required' };
    return { user: linkGoogle(sameEmail.id, profile), created: false };
  }

  if (intent !== 'signup') return { error: 'no_account' };
  if (!allowSignup) return { error: 'signup_closed' };
  // The super admin's email is reserved (see gateway.js signup).
  if (adminEmail && profile.email === adminEmail) return { error: 'link_required' };

  const user = createUser({
    email: profile.email,
    name: profile.name,
    password: '',
    credit: freeCredit,
    accountType,
    google: profile,
    // With no credit given here, the gateway decides on the free trial.
    trialStatus: freeCredit > 0 ? 'granted' : 'pending'
  });
  return { user, created: true };
}

export function createGoogleAuth({
  cookieName,
  cookieOptions,
  currentUser,
  sessionValue = (user) => String(user.id),
  onSignIn = () => {},
  adminEmail = '',
  allowSignup = true,
  freeCredit = 0,
  limited = () => false,
  log = { info() {}, warn() {} },
  env = process.env
}) {
  const router = express.Router();

  const redirectUri = (req) => {
    const base = googleConfig(env).redirectBase || `${req.protocol}://${req.get('host')}`;
    return `${base}${CALLBACK_PATH}`;
  };

  const stateCookieOptions = (req) => ({ ...cookieOptions(req), maxAge: STATE_TTL_MS, path: '/api/auth/google' });

  // Where to send the browser afterwards, with a short code the page explains.
  const back = (intent, key, value) => {
    const page = intent === 'link' ? '/account' : intent === 'calendar' ? '/calendar' : isSheets(intent) ? '/products' : intent === 'gmail' ? '/email' : '/login';
    const extra = intent === 'signup' && page === '/login' ? 'mode=signup&' : '';
    return `${page}?${extra}${key}=${value}`;
  };

  router.get('/google', (req, res) => {
    const cfg = googleConfig(env);
    const intent = INTENTS.includes(req.query.intent) ? req.query.intent : 'login';
    if (!cfg.enabled) return res.redirect(back(intent, 'error', 'google_off'));
    if (limited(req.ip)) return res.redirect(back(intent, 'error', 'too_many'));

    const user = currentUser(req);
    if (needsSession(intent)) {
      if (!user) return res.redirect('/login');
      if (intent !== 'link' && isSuperAdmin(user)) return res.redirect('/');
      if ((isSheets(intent) || intent === 'gmail') && user.account_type !== 'business') return res.redirect('/account');
    }

    const state = randomState();
    const { verifier, challenge } = pkcePair();
    const uri = redirectUri(req);
    res.cookie(
      STATE_COOKIE,
      JSON.stringify({
        state,
        verifier,
        intent,
        accountType: req.query.accountType === 'business' ? 'business' : 'personal',
        userId: user?.id || null,
        redirectUri: uri,
        at: Date.now()
      }),
      stateCookieOptions(req)
    );
    return res.redirect(
      buildAuthUrl({
        clientId: cfg.clientId,
        redirectUri: uri,
        scopes: scopesFor(intent),
        state,
        codeChallenge: challenge,
        offline: isOffline(intent),
        loginHint: isOffline(intent) ? user.google_email || user.email : ''
      })
    );
  });

  router.get('/google/callback', async (req, res) => {
    const cfg = googleConfig(env);
    let saved = null;
    try {
      saved = JSON.parse(req.signedCookies?.[STATE_COOKIE] || '');
    } catch {
      saved = null;
    }
    const { maxAge, ...clearOptions } = stateCookieOptions(req);
    res.clearCookie(STATE_COOKIE, clearOptions);
    const intent = INTENTS.includes(saved?.intent) ? saved.intent : 'login';

    if (!cfg.enabled) return res.redirect(back(intent, 'error', 'google_off'));
    if (!saved || Date.now() - saved.at > STATE_TTL_MS || req.query.state !== saved.state) {
      return res.redirect(back(intent, 'error', 'expired'));
    }
    if (req.query.error || !req.query.code) return res.redirect(back(intent, 'error', 'cancelled'));

    // Linking, Calendar, Sheets and Gmail belong to whoever started the flow.
    const sessionUser = currentUser(req);
    if (needsSession(intent) && sessionUser?.id !== saved.userId) {
      return res.redirect(back(intent, 'error', 'expired'));
    }

    try {
      const tokens = await exchangeCode({
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        code: String(req.query.code),
        verifier: saved.verifier,
        redirectUri: saved.redirectUri
      });
      const profile = await fetchUserInfo(tokens.access_token);

      if (intent === 'calendar') {
        const scope = String(tokens.scope || '');
        if (!scope.includes('/auth/calendar.events')) return res.redirect(back(intent, 'error', 'calendar_scope'));
        const previous = getCalendarConnection(sessionUser.id);
        // Without a refresh token the connection would die within the hour.
        if (!tokens.refresh_token && !(previous?.google_email === profile.email && previous.refresh_token)) {
          return res.redirect(back(intent, 'error', 'calendar_offline'));
        }
        saveCalendarConnection(sessionUser.id, {
          googleEmail: profile.email,
          accessToken: encryptSecret(tokens.access_token, env),
          refreshToken: tokens.refresh_token ? encryptSecret(tokens.refresh_token, env) : null,
          expiresAt: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
          scope
        });
        log.info({ userId: sessionUser.id }, 'Google Calendar connected');
        return res.redirect(back(intent, 'google', 'connected'));
      }

      if (isSheets(intent)) {
        const granted = String(tokens.scope || '').split(/\s+/);
        const canWrite = granted.includes(SHEETS_WRITE_SCOPE);
        if (!canWrite && (intent === 'sheets_orders' || !granted.includes(SHEETS_READ_SCOPE))) {
          return res.redirect(back(intent, 'error', 'sheets_scope'));
        }
        const previous = getSheetsConnection(sessionUser.id);
        if (!tokens.refresh_token && !(previous?.google_email === profile.email && previous.refresh_token)) {
          return res.redirect(back(intent, 'error', 'sheets_offline'));
        }
        saveSheetsConnection(sessionUser.id, {
          googleEmail: profile.email,
          accessToken: encryptSecret(tokens.access_token, env),
          refreshToken: tokens.refresh_token ? encryptSecret(tokens.refresh_token, env) : null,
          expiresAt: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
          scope: String(tokens.scope || '')
        });
        log.info({ userId: sessionUser.id }, 'Google Sheets connected');
        return res.redirect(back(intent, 'google', 'connected'));
      }

      if (intent === 'gmail') {
        const granted = String(tokens.scope || '').split(/\s+/);
        if (!granted.includes(GMAIL_READ_SCOPE) || !granted.includes(GMAIL_SEND_SCOPE)) {
          return res.redirect(back(intent, 'error', 'gmail_scope'));
        }
        const previous = getGmailConnection(sessionUser.id);
        if (!tokens.refresh_token && !(previous?.google_email === profile.email && previous.refresh_token)) {
          return res.redirect(back(intent, 'error', 'gmail_offline'));
        }
        saveGmailConnection(sessionUser.id, {
          googleEmail: profile.email,
          accessToken: encryptSecret(tokens.access_token, env),
          refreshToken: tokens.refresh_token ? encryptSecret(tokens.refresh_token, env) : null,
          expiresAt: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
          scope: String(tokens.scope || '')
        });
        log.info({ userId: sessionUser.id }, 'Gmail connected');
        return res.redirect(back(intent, 'google', 'connected'));
      }

      if (intent === 'link') {
        if (!profile.emailVerified) return res.redirect(back(intent, 'error', 'email_unverified'));
        const owner = getUserByGoogleId(profile.id);
        if (owner && owner.id !== sessionUser.id) return res.redirect(back(intent, 'error', 'google_taken'));
        linkGoogle(sessionUser.id, profile);
        log.info({ userId: sessionUser.id }, 'Google account linked');
        return res.redirect(back(intent, 'google', 'linked'));
      }

      const result = resolveGoogleSignIn({
        profile,
        intent,
        accountType: saved.accountType,
        adminEmail,
        allowSignup,
        freeCredit
      });
      if (result.error) return res.redirect(back(intent, 'error', result.error));
      if (!result.created) linkGoogle(result.user.id, profile); // refresh name picture / email
      touchLogin(result.user.id);
      res.cookie(cookieName, sessionValue(getUserById(result.user.id)), cookieOptions(req));
      const user = onSignIn(getUserById(result.user.id), result.created, req) || getUserById(result.user.id);
      log.info({ userId: user.id, created: result.created }, 'Google sign in');
      return res.redirect('/dashboard');
    } catch (err) {
      // Only the message: never codes or tokens.
      log.warn({ err: err.message, intent }, 'Google sign in failed');
      return res.redirect(back(intent, 'error', 'google_failed'));
    }
  });

  return router;
}

// Mounted under /api/account (user already checked): unlink Google sign in and
// disconnect Google Calendar.
export function createGoogleAccountRoutes({ env = process.env, log = { info() {} } } = {}) {
  const router = express.Router();

  router.delete('/google', (req, res) => {
    if (!req.user.google_id) return res.status(404).json({ error: 'No Google account is connected.' });
    if (!req.user.password_hash) {
      return res.status(400).json({ error: 'Set a password first, or you will not be able to log in.' });
    }
    unlinkGoogle(req.user.id);
    return res.json({ ok: true });
  });

  router.delete('/calendar', async (req, res) => {
    const connection = getCalendarConnection(req.user.id);
    if (!connection) return res.json({ ok: true });
    deleteCalendarConnection(req.user.id);
    await revokeUnlessShared(connection, [getSheetsConnection(req.user.id), getGmailConnection(req.user.id)], env);
    log.info({ userId: req.user.id }, 'Google Calendar disconnected');
    return res.json({ ok: true });
  });

  router.delete('/sheets', async (req, res) => {
    const connection = getSheetsConnection(req.user.id);
    if (!connection) return res.json({ ok: true });
    deleteSheetsConnection(req.user.id);
    await revokeUnlessShared(connection, [getCalendarConnection(req.user.id), getGmailConnection(req.user.id)], env);
    log.info({ userId: req.user.id }, 'Google Sheets disconnected');
    return res.json({ ok: true });
  });

  router.delete('/gmail', async (req, res) => {
    const connection = getGmailConnection(req.user.id);
    if (!connection) return res.json({ ok: true });
    deleteGmailConnection(req.user.id);
    await revokeUnlessShared(connection, [getCalendarConnection(req.user.id), getSheetsConnection(req.user.id)], env);
    log.info({ userId: req.user.id }, 'Gmail disconnected');
    return res.json({ ok: true });
  });

  return router;
}
