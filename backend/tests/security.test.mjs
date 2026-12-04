// Login sessions, password reset, email checks, the free-trial guard, the
// admin action log and server alerts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-security-'));
const master = await import('../master.js');
master.openMasterDb(path.join(tmp, 'master.db'));
const sec = await import('../security.js');
const { createAuthFlows } = await import('../authFlows.js');
const mailer = await import('../mailer.js');
const { createAlerter, createCrashCounter } = await import('../alerts.js');
const { resolveSessionSecret, encryptSecret, decryptSecret } = await import('../secrets.js');

const sent = [];
mailer.setMailSender(async (mail) => {
  sent.push(mail);
});
const env = { SMTP_HOST: 'smtp.test', MAIL_FROM: 'no-reply@sheuli.test', APP_URL: 'https://app.test' };
const origin = (over = {}) => ({ ip: '103.10.1.1', device: 'dev-aaaaaaaaaaaaaaaa', fp: 'fp-aaaaaaaaaaaaaaaa', ...over });
let n = 0;
const newUser = (over = {}) => {
  n += 1;
  return master.createUser({ email: `u${n}@example.com`, name: `U${n}`, password: 'password123', trialStatus: 'pending', ...over });
};

const verified = [];
const app = express();
app.use(express.json());
app.use(cookieParser('test'));
app.use(
  '/api/auth',
  createAuthFlows({
    env,
    currentUser: (req) => sec.userFromSession(req.signedCookies?.uid),
    issueSession: (res, req, user) => res.cookie('uid', sec.sessionValue(user), { signed: true }),
    onVerified: (user) => verified.push(user.id)
  })
);
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const linkToken = (mail) => new URL(/https?:\/\/\S+/.exec(mail.text)[0]).searchParams.get('token');

await runCases('security', {
  'a weak or missing session secret is replaced by a generated one that is kept': () => {
    const e1 = { SESSION_SECRET: 'change-this-to-a-long-random-string' };
    const s1 = resolveSessionSecret({ env: e1, dir: tmp, log: {} });
    assert.ok(s1.length >= 64);
    assert.equal(e1.SESSION_SECRET, s1);
    assert.equal(resolveSessionSecret({ env: {}, dir: tmp, log: {} }), s1);
    const strong = 'x'.repeat(40);
    assert.equal(resolveSessionSecret({ env: { SESSION_SECRET: strong }, dir: tmp, log: {} }), strong);
  },

  'tokens encrypted with the old default secret can still be read': () => {
    const old = encryptSecret('refresh-token', {});
    const e = { SESSION_SECRET: 'short' };
    resolveSessionSecret({ env: e, dir: path.join(tmp, 'other'), log: {} });
    assert.equal(decryptSecret(old, e), 'refresh-token');
    assert.equal(decryptSecret(encryptSecret('new', e), e), 'new');
  },

  'ending all sessions makes old cookies worthless; legacy id-only cookies work until then': () => {
    const user = newUser();
    const value = sec.sessionValue(user);
    assert.equal(sec.userFromSession(value).id, user.id);
    assert.equal(sec.userFromSession(String(user.id)).id, user.id);
    const after = sec.endAllSessions(user.id);
    assert.equal(sec.userFromSession(value), null);
    assert.equal(sec.userFromSession(String(user.id)), null);
    assert.equal(sec.userFromSession(sec.sessionValue(after)).id, user.id);
    assert.equal(sec.userFromSession('1.x'), null);
  },

  'gmail aliases are one person': () => {
    assert.equal(master.emailKey('A.B+promo@GoogleMail.com'), 'ab@gmail.com');
    assert.equal(master.emailKey('a.b+x@yahoo.com'), 'a.b@yahoo.com');
  },

  'one free trial per email, device, browser on a network, and network': () => {
    const first = newUser({ email: 'kazi.n@gmail.com', signup: origin() });
    sec.recordAuthEvent({ userId: first.id, kind: 'signup', origin: origin() });
    assert.equal(sec.settleTrial(first, { amountUsd: 1, origin: origin(), env: {} }).trial_status, 'granted');
    assert.equal(master.getBalance(first.id), 1);

    const alias = newUser({ email: 'kazin+2@gmail.com' });
    assert.equal(sec.trialBlockReason({ userId: alias.id, email: alias.email, origin: origin({ ip: '8.8.8.8', device: 'zzzzzzzzzzzzzzzzzz', fp: '' }) }), 'email');

    const sameDevice = newUser();
    assert.equal(sec.trialBlockReason({ userId: sameDevice.id, email: sameDevice.email, origin: origin({ ip: '8.8.4.4', fp: '' }) }), 'device');

    // Private browsing: new device id, same browser fingerprint and network.
    const incognito = newUser();
    assert.equal(
      sec.trialBlockReason({ userId: incognito.id, email: incognito.email, origin: origin({ device: 'newdevice-0000000000' }) }),
      'device'
    );

    const sameNetwork = newUser();
    assert.equal(
      sec.trialBlockReason({ userId: sameNetwork.id, email: sameNetwork.email, origin: origin({ device: 'other-device-11111111', fp: 'fp-bbbbbbbbbbbbbbbb' }), env: {} }),
      'network'
    );
    assert.equal(
      sec.trialBlockReason({ userId: sameNetwork.id, email: sameNetwork.email, origin: origin({ device: 'other-device-11111111', fp: 'fp-bbbbbbbbbbbbbbbb' }), env: { TRIAL_PER_IP: '2' } }),
      null
    );

    const blocked = sec.settleTrial(sameNetwork, { amountUsd: 1, origin: origin({ device: 'other-device-11111111', fp: 'fp-b' }), env: {} });
    assert.equal(blocked.trial_status, 'blocked');
    assert.equal(blocked.trial_reason, 'network');
    assert.equal(master.getBalance(blocked.id), 0);

    const elsewhere = newUser();
    assert.equal(sec.trialBlockReason({ userId: elsewhere.id, email: elsewhere.email, origin: { ip: '27.147.1.1', device: 'fresh-device-2222222', fp: 'fp-cccccccccccccccc' } }), null);
    // A proxy that hides the real address must not block everyone.
    assert.equal(sec.trialBlockReason({ userId: elsewhere.id, email: elsewhere.email, origin: { ip: '127.0.0.1' } }), null);
  },

  'throwaway inboxes get no free trial': () => {
    const user = newUser({ email: 'x@mailinator.com' });
    assert.equal(sec.trialBlockReason({ userId: user.id, email: user.email, origin: {} }), 'disposable');
  },

  'related accounts show what they share': () => {
    const a = newUser({ signup: { ip: '45.1.1.1', device: 'shared-device-3333333' } });
    const b = newUser({ signup: { ip: '45.1.1.2', device: 'shared-device-3333333' } });
    const related = sec.relatedAccounts(a.id);
    const match = related.find((r) => r.id === b.id);
    assert.ok(match);
    assert.ok(match.why.includes('device'));
  },

  'forgot password sends one working link; the reset logs out every device': async () => {
    const user = newUser({ email: 'reset@example.com' });
    const oldCookie = sec.sessionValue(user);
    sent.length = 0;
    const res = await post('/api/auth/forgot', { email: 'Reset@Example.com', lang: 'bn' });
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /পাসওয়ার্ড/);
    const token = linkToken(sent[0]);

    const check = await (await fetch(`${base}/api/auth/reset/check?token=${token}`)).json();
    assert.equal(check.valid, true);
    assert.equal((await post('/api/auth/reset', { token, password: 'short' })).status, 400);
    assert.equal((await post('/api/auth/reset', { token, password: 'a-new-password' })).status, 200);
    assert.equal((await post('/api/auth/reset', { token, password: 'again-password' })).status, 400);

    const after = master.getUserById(user.id);
    assert.ok(master.verifyPassword('a-new-password', after.password_hash));
    assert.equal(sec.userFromSession(oldCookie), null);
  },

  'forgot password says the same for unknown emails': async () => {
    sent.length = 0;
    const res = await post('/api/auth/forgot', { email: 'nobody@example.com' });
    assert.equal(res.status, 200);
    assert.equal(sent.length, 0);
  },

  'the email check link confirms the email once and logs that browser in': async () => {
    const user = newUser({ email: 'verify@example.com' });
    const token = sec.createAuthToken(user.id, 'verify', 60_000);
    const res = await fetch(`${base}/api/auth/verify?token=${token}`, { redirect: 'manual' });
    assert.equal(res.headers.get('location'), '/dashboard?verified=1');
    assert.match(res.headers.getSetCookie().join(';'), /uid=/);
    assert.equal(master.getUserById(user.id).email_verified, 1);
    assert.ok(verified.includes(user.id));
    const again = await fetch(`${base}/api/auth/verify?token=${token}`, { redirect: 'manual' });
    assert.equal(again.headers.get('location'), '/login?error=verify_expired');
  },

  'admin actions are logged and can be filtered': () => {
    const admin = { id: 999, email: 'boss@example.com' };
    const target = newUser();
    sec.logAdminAction({ admin, action: 'credit_added', target, detail: { points: 5000 }, ip: '::ffff:1.2.3.4' });
    sec.logAdminAction({ admin, action: 'role_changed', target, detail: { to: 'superadmin' } });
    const all = sec.listAdminActions({ userId: target.id });
    assert.equal(all.length, 2);
    assert.equal(all[1].detail.points, 5000);
    assert.equal(all[1].ip, '1.2.3.4');
    assert.equal(sec.listAdminActions({ action: 'role_changed', userId: target.id }).length, 1);
  },

  'limiters lock after the limit and can be reset': () => {
    const limit = sec.createLimiter(2, 60_000);
    assert.equal(limit('k'), false);
    assert.equal(limit('k'), false);
    assert.equal(limit.blocked('k'), true);
    assert.equal(limit('k'), true);
    limit.reset('k');
    assert.equal(limit.blocked('k'), false);
  },

  'a bot crashing 3 times in 10 minutes raises one alert, repeated at most hourly': async () => {
    let clock = 0;
    const counter = createCrashCounter({ limit: 3, windowMs: 600_000, now: () => clock });
    assert.equal(counter.crashed(7), false);
    clock += 1000;
    assert.equal(counter.crashed(7), false);
    clock += 1000;
    assert.equal(counter.crashed(7), true);

    const calls = [];
    const send = async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return new Response('{}');
    };
    const alert = createAlerter({ env: { ALERT_TELEGRAM_BOT_TOKEN: 't', ALERT_TELEGRAM_CHAT_ID: '1' }, send, now: () => clock });
    assert.deepEqual(await alert({ key: 'crash:7', kind: 'bot_crash', title: 'Bot keeps crashing', userId: 7 }), ['telegram']);
    assert.deepEqual(await alert({ key: 'crash:7', kind: 'bot_crash', title: 'Bot keeps crashing', userId: 7 }), []);
    assert.equal(calls.length, 1);
    assert.match(calls[0].body.text, /Bot keeps crashing/);
    assert.equal(sec.listAlerts(5)[0].kind, 'bot_crash');
    assert.ok(sec.countUnseenAlerts() >= 1);
    sec.markAlertsSeen();
    assert.equal(sec.countUnseenAlerts(), 0);
  }
});

server.close();
fs.rmSync(tmp, { recursive: true, force: true });
