// Google sign in, sign up (personal / business), linking and Calendar connect,
// run over real HTTP against a fake Google.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-google-'));
const master = await import('../master.js');
master.openMasterDb(path.join(tmp, 'master.db'));
const google = await import('../google.js');
const { createGoogleAuth, createGoogleAccountRoutes } = await import('../googleAuth.js');
const { decryptSecret } = await import('../secrets.js');

const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) };
let profile;
let scope = 'openid email';
const exchanged = [];
google.setFetch(async (url, options = {}) => {
  if (url.includes('/token')) {
    exchanged.push(new URLSearchParams(options.body));
    return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope }));
  }
  if (url.includes('userinfo')) return new Response(JSON.stringify(profile));
  return new Response('{}');
});

const cookieOptions = () => ({ signed: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: 100000 });
const currentUser = (req) => master.getUserById(Number(req.signedCookies?.uid)) || null;
const app = express();
app.use(cookieParser('test'));
app.use('/api/auth', createGoogleAuth({ cookieName: 'uid', cookieOptions, currentUser, env, freeCredit: 1, adminEmail: 'boss@example.com' }));
app.use('/api/account', (req, res, next) => { req.user = currentUser(req); next(); }, createGoogleAccountRoutes({ env }));
const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;

// A tiny cookie jar.
function browser() {
  const jar = new Map();
  const go = async (url, options = {}) => {
    const res = await fetch(base + url, { ...options, redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [k, ...v] = pair.split('=');
      if (v.join('=')) jar.set(k, v.join('=')); else jar.delete(k);
    }
    return res;
  };
  // Starts a flow and returns from "Google" with the same state.
  go.flow = async (query) => {
    const start = await go(`/api/auth/google?${query}`);
    const state = new URL(start.headers.get('location'), base).searchParams.get('state');
    const done = await go(`/api/auth/google/callback?code=c&state=${state}`);
    return done.headers.get('location');
  };
  go.jar = jar;
  return go;
}
const person = (id, email, verified = true) => ({ sub: id, email, email_verified: verified, name: 'Test Person', picture: 'https://example.com/p.png' });

await runCases('google auth', {
  'the redirect carries state and PKCE, and no secret': async () => {
    const res = await browser()('/api/auth/google?intent=signup');
    const url = new URL(res.headers.get('location'));
    assert.equal(url.hostname, 'accounts.google.com');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.match(url.searchParams.get('redirect_uri'), /\/api\/auth\/google\/callback$/);
    assert.doesNotMatch(url.toString(), /secret/);
  },
  'a new person registers as personal': async () => {
    profile = person('g1', 'new@example.com');
    const go = browser();
    assert.equal(await go.flow('intent=signup&accountType=personal'), '/dashboard');
    const user = master.getUserByEmail('new@example.com');
    assert.deepEqual([user.account_type, user.google_id, user.password_hash, user.credit_usd], ['personal', 'g1', '', 1]);
    assert.ok(go.jar.has('uid'));
    assert.ok(exchanged.at(-1).get('code_verifier'));
  },
  'a new person registers as business': async () => {
    profile = person('g2', 'shop@example.com');
    await browser().flow('intent=signup&accountType=business');
    assert.equal(master.getUserByEmail('shop@example.com').account_type, 'business');
  },
  'signing in again finds the same account': async () => {
    profile = person('g1', 'new@example.com');
    assert.equal(await browser().flow('intent=login'), '/dashboard');
    assert.equal(master.listUsers().filter((u) => u.email === 'new@example.com').length, 1);
  },
  'log in without an account asks to register': async () => {
    profile = person('g3', 'nobody@example.com');
    assert.equal(await browser().flow('intent=login'), '/login?error=no_account');
  },
  'an unverified email is refused': async () => {
    profile = person('g4', 'fake@example.com', false);
    assert.equal(await browser().flow('intent=signup'), '/login?mode=signup&error=email_unverified');
  },
  'a password account is never taken over by a matching email': async () => {
    const user = master.createUser({ email: 'old@example.com', password: 'secret12' });
    profile = person('g5', 'old@example.com');
    assert.equal(await browser().flow('intent=signup'), '/login?mode=signup&error=link_required');
    assert.equal(master.getUserById(user.id).google_id, null);
  },
  'the reserved admin email cannot be registered': async () => {
    profile = person('g6', 'boss@example.com');
    assert.equal(await browser().flow('intent=signup'), '/login?mode=signup&error=link_required');
  },
  'a forged state is rejected': async () => {
    const go = browser();
    await go('/api/auth/google?intent=login');
    const res = await go('/api/auth/google/callback?code=c&state=forged');
    assert.equal(res.headers.get('location'), '/login?error=expired');
    assert.equal(go.jar.has('uid'), false);
  },
  'a logged-in account links Google, but not one already in use': async () => {
    const go = browser();
    profile = person('g7', 'linker@example.com');
    await go.flow('intent=signup');
    const other = browser();
    profile = person('g8', 'second@example.com');
    await other.flow('intent=signup');
    profile = person('g7', 'linker@example.com');
    assert.equal(await other.flow('intent=link'), '/account?error=google_taken');
  },
  'a Google-only account cannot unlink its only way in': async () => {
    const go = browser();
    profile = person('g1', 'new@example.com');
    await go.flow('intent=login');
    assert.equal((await go('/api/account/google', { method: 'DELETE' })).status, 400);
  },
  'Calendar needs the calendar permission, then stores encrypted tokens': async () => {
    const go = browser();
    profile = person('g1', 'new@example.com');
    await go.flow('intent=login');
    const id = master.getUserByEmail('new@example.com').id;
    assert.equal(await go.flow('intent=calendar'), '/calendar?error=calendar_scope');
    scope = 'openid https://www.googleapis.com/auth/calendar.events';
    assert.equal(await go.flow('intent=calendar'), '/calendar?google=connected');
    const row = master.getCalendarConnection(id);
    assert.notEqual(row.refresh_token, 'rt');
    assert.equal(decryptSecret(row.refresh_token, env), 'rt');
    assert.equal((await go('/api/account/calendar', { method: 'DELETE' })).status, 200);
    assert.equal(master.getCalendarConnection(id), null);
  },
  'an existing database gains the new columns without losing users': async () => {
    const { default: Database } = await import('better-sqlite3');
    master.closeMasterDb();
    const file = path.join(tmp, 'old.db');
    const old = new Database(file);
    old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', credit_usd REAL NOT NULL DEFAULT 0, used_usd REAL NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT)`);
    old.prepare("INSERT INTO users (email, password_hash, credit_usd) VALUES ('keep@example.com', 'x', 5)").run();
    old.close();
    master.openMasterDb(file);
    const user = master.publicUser(master.getUserByEmail('keep@example.com'));
    assert.deepEqual([user.accountType, user.google, user.credit], ['personal', null, 5]);
  }
});
server.close();
master.closeMasterDb();
