// Phone notifications and first-run setup, against a throwaway database and a
// stand-in for the push services (nothing leaves this machine).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-helper-push-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  TENANT_MODE: '',
  DASHBOARD_PASSWORD: 'test-password',
  OPENAI_API_KEY: 'test-key',
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent'
});

const { default: express } = await import('express');
const { isAllowedEndpoint, getVapidKeys, vapidHeader, notify } = await import('../push.js');
const { getAllSettings, listPushSubscriptions, upsertContact, setSetting, closeDb } = await import('../db.js');
const { default: pushRouter } = await import('../routes/push.js');
const { default: settingsRouter } = await import('../routes/settings.js');

const app = express();
app.use(express.json());
app.use('/api/push', pushRouter);
app.use('/api/settings', settingsRouter);
const api = http.createServer(app);
await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));

async function call(method, url, body) {
  const res = await fetch(`http://127.0.0.1:${api.address().port}/api${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body && JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}

const GOOD = 'https://fcm.googleapis.com/fcm/send/abc123';
const OTHER = 'https://updates.push.services.mozilla.com/wpush/v2/xyz';
const sent = [];
let status = 201;
const send = async (url, options) => {
  sent.push({ url, options });
  return { ok: status < 300, status };
};

const cases = {
  'only real push services are accepted': () => {
    for (const url of [GOOD, OTHER, 'https://web.push.apple.com/Q1', 'https://db5p.notify.windows.com/w/?token=1']) {
      assert.equal(isAllowedEndpoint(url), true, url);
    }
    for (const url of [
      'http://fcm.googleapis.com/x',
      'https://localhost/x',
      'https://169.254.169.254/latest',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/https://fcm.googleapis.com',
      'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x',
      'not a url',
      null
    ]) {
      assert.equal(isAllowedEndpoint(url), false, String(url));
    }
  },

  'the push is signed with the account’s own key': () => {
    const keys = getVapidKeys();
    assert.deepEqual(getVapidKeys(), keys, 'a new key each time would break subscriptions');
    assert.equal(Buffer.from(keys.publicKey, 'base64url').length, 65);

    const header = vapidHeader(GOOD, keys, 'mailto:a@example.com', Date.parse('2026-01-01T00:00:00Z'));
    const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/);
    assert.equal(k, keys.publicKey);
    const [head, claims, signature] = jwt.split('.');
    const body = JSON.parse(Buffer.from(claims, 'base64url'));
    assert.equal(body.aud, 'https://fcm.googleapis.com');
    assert.equal(body.exp, Date.parse('2026-01-01T12:00:00Z') / 1000);
    const { x, y, crv, kty } = keys.privateJwk;
    const valid = crypto.verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      { key: crypto.createPublicKey({ key: { x, y, crv, kty }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url')
    );
    assert.equal(valid, true);
  },

  'the private key is never part of the settings': () => {
    assert.ok(!JSON.stringify(getAllSettings()).includes(getVapidKeys().privateJwk.d));
  },

  'nothing is sent without a subscription': async () => {
    assert.equal(await notify('test', '', { send }), 0);
    assert.equal((await call('POST', '/push/test')).status, 400);
    assert.equal(sent.length, 0);
  },

  'subscriptions are checked before being saved': async () => {
    assert.equal((await call('POST', '/push/subscription', { endpoint: 'https://localhost/x' })).status, 400);
    assert.equal((await call('POST', '/push/subscription', { endpoint: GOOD })).status, 200);
    assert.equal((await call('POST', '/push/subscription', { endpoint: GOOD })).status, 200);
    assert.equal(listPushSubscriptions().length, 1);
  },

  'a push is empty and the text stays on this server': async () => {
    await notify('urgent', 'Rafi', { send });
    const [push] = sent;
    assert.equal(push.url, GOOD);
    assert.equal(push.options.body, undefined);
    assert.equal(push.options.headers['Content-Length'], '0');
    assert.equal(push.options.redirect, 'error');
    const latest = (await call('GET', '/push/latest')).body;
    assert.deepEqual(latest, { title: 'Urgent message', body: 'Rafi', url: '/messages', tag: 'urgent' });
  },

  'repeats are held back, and the text follows the chosen language': async () => {
    await notify('urgent', 'Rafi', { send });
    assert.equal(sent.length, 1);
    setSetting('uiLanguage', 'bn');
    await notify('reminder', 'kal 5 tay', { send });
    assert.equal(sent.length, 2);
    assert.equal((await call('GET', '/push/latest')).body.title, 'রিমাইন্ডার');
  },

  'a dropped subscription is forgotten': async () => {
    status = 410;
    await notify('test', '', { send });
    status = 201;
    assert.equal(listPushSubscriptions().length, 0);
  },

  'unsubscribing removes the device': async () => {
    await call('POST', '/push/subscription', { endpoint: OTHER });
    await call('DELETE', '/push/subscription', { endpoint: OTHER });
    assert.equal(listPushSubscriptions().length, 0);
  },

  'only the newest ten devices are kept': async () => {
    for (let i = 0; i < 12; i += 1) await call('POST', '/push/subscription', { endpoint: `${GOOD}-${i}` });
    const kept = listPushSubscriptions().map((s) => s.endpoint);
    assert.equal(kept.length, 10);
    assert.ok(!kept.includes(`${GOOD}-0`) && kept.includes(`${GOOD}-11`));
  },

  'a new account is offered setup, one with chats is not': async () => {
    assert.equal(getAllSettings().onboardingDone, false);
    upsertContact({ id: 'old@c.us', number: '1' });
    assert.equal(getAllSettings().onboardingDone, true);
    assert.equal((await call('PUT', '/settings', { onboardingDone: false })).body.onboardingDone, false);
  },

  'language and setup values are validated': async () => {
    assert.equal((await call('PUT', '/settings', { uiLanguage: 'fr' })).status, 400);
    assert.equal((await call('PUT', '/settings', { uiLanguage: 'en' })).status, 200);
    assert.equal((await call('PUT', '/settings', { onboardingDone: 'yes' })).status, 400);
  }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    await run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
  }
}

const total = Object.keys(cases).length;
console.log(`\n${total - failed}/${total} push and setup test cases passed.`);

api.close();
closeDb();
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
process.exit(failed ? 1 : 0);
