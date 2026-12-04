// "Forgot password", password reset and email check links, mounted under
// /api/auth by the gateway. A factory, so tests can run it on its own.
import express from 'express';
import { getUserByEmail, setUserPassword, getUserById } from './master.js';
import { createAuthToken, checkAuthToken, useAuthToken, endAllSessions, markEmailVerified, recordAuthEvent, createLimiter } from './security.js';
import { mailConfig, sendMail, accountEmail } from './mailer.js';

export const RESET_TTL_MS = 60 * 60_000;
export const VERIFY_TTL_MS = 2 * 24 * 60 * 60_000;
export const MIN_PASSWORD = 8;

const lang = (value) => (value === 'bn' ? 'bn' : 'en');

// Public address of the dashboard for links in emails.
export function appUrl(req, env = process.env) {
  const base = String(env.APP_URL || env.GOOGLE_REDIRECT_BASE || '').trim().replace(/\/+$/, '');
  return base || `${req.protocol}://${req.get('host')}`;
}

export function passwordProblem(password) {
  const p = String(password || '');
  if (p.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (p.length > 200) return 'Password is too long.';
  return null;
}

// Sends the email check link. Resolves true if an email went out.
export async function sendVerification(user, req, { env = process.env, language = 'en', log } = {}) {
  if (!mailConfig(env).enabled) return false;
  const token = createAuthToken(user.id, 'verify', VERIFY_TTL_MS);
  const url = `${appUrl(req, env)}/api/auth/verify?token=${encodeURIComponent(token)}`;
  try {
    await sendMail({ to: user.email, ...accountEmail('verify', { url, lang: language }) }, env);
    return true;
  } catch (err) {
    log?.warn({ err: err.message, userId: user.id }, 'Could not send the email check link');
    return false;
  }
}

export function createAuthFlows({
  env = process.env,
  log = { info() {}, warn() {} },
  currentUser,
  issueSession,
  originOf = () => ({}),
  onVerified = (user) => user
}) {
  const router = express.Router();
  const forgotByIp = createLimiter(10, 60 * 60_000);
  const forgotByEmail = createLimiter(3, 60 * 60_000);
  const resetByIp = createLimiter(20, 60 * 60_000);
  const resendByUser = createLimiter(3, 60 * 60_000);

  router.get('/password-options', (req, res) => res.json({ emailEnabled: mailConfig(env).enabled, minLength: MIN_PASSWORD }));

  // Always the same answer, so nobody can learn which emails have accounts.
  router.post('/forgot', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!mailConfig(env).enabled) {
      return res.status(503).json({ error: 'Password reset by email is not available yet. Please contact support.' });
    }
    if (forgotByIp(req.ip)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    const done = () => res.json({ ok: true });
    if (!email || email.length > 120 || forgotByEmail(email)) return done();
    const user = getUserByEmail(email);
    if (!user || user.disabled) return done();
    const token = createAuthToken(user.id, 'reset', RESET_TTL_MS);
    const url = `${appUrl(req, env)}/reset-password?token=${encodeURIComponent(token)}`;
    recordAuthEvent({ userId: user.id, email: user.email, kind: 'reset_requested', origin: originOf(req) });
    try {
      await sendMail({ to: user.email, ...accountEmail('reset', { url, lang: lang(req.body?.lang) }) }, env);
      log.info({ userId: user.id }, 'Password reset link sent');
    } catch (err) {
      log.warn({ err: err.message, userId: user.id }, 'Could not send the password reset link');
    }
    return done();
  });

  // Lets the reset page say at once that a link is old.
  router.get('/reset/check', (req, res) => {
    const user = checkAuthToken(String(req.query.token || ''), 'reset');
    res.json({ valid: Boolean(user), email: user ? user.email.replace(/^(.).*(@.*)$/, '$1•••$2') : null });
  });

  router.post('/reset', (req, res) => {
    if (resetByIp(req.ip)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    const password = String(req.body?.password || '');
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    const user = useAuthToken(String(req.body?.token || ''), 'reset');
    if (!user) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    setUserPassword(user.id, password);
    // Whoever had the old password is logged out everywhere. The reset link
    // reached this person's inbox, so the email is also confirmed.
    endAllSessions(user.id);
    if (!user.email_verified) onVerified(markEmailVerified(user.id), req);
    recordAuthEvent({ userId: user.id, email: user.email, kind: 'password_reset', origin: originOf(req) });
    log.info({ userId: user.id }, 'Password reset');
    return res.json({ ok: true });
  });

  router.get('/verify', (req, res) => {
    const user = useAuthToken(String(req.query.token || ''), 'verify');
    if (!user) return res.redirect('/login?error=verify_expired');
    const verified = markEmailVerified(user.id);
    onVerified(verified, req);
    recordAuthEvent({ userId: user.id, email: user.email, kind: 'email_verified', origin: originOf(req) });
    // Opening the link in a fresh browser also logs that browser in.
    const signedIn = currentUser(req);
    if (!signedIn || signedIn.id !== user.id) issueSession(res, req, getUserById(user.id));
    return res.redirect('/dashboard?verified=1');
  });

  router.post('/resend-verification', async (req, res) => {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Not authenticated' });
    if (user.email_verified) return res.json({ ok: true, alreadyVerified: true });
    if (!mailConfig(env).enabled) return res.status(503).json({ error: 'Email is not set up on this server yet.' });
    if (resendByUser(`u${user.id}`)) return res.status(429).json({ error: 'Too many emails. Please try again in an hour.' });
    const sent = await sendVerification(user, req, { env, language: lang(req.body?.lang), log });
    if (!sent) return res.status(502).json({ error: 'The email could not be sent. Please try again later.' });
    return res.json({ ok: true });
  });

  return router;
}
