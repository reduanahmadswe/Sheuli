// Messenger and Instagram: webhook signatures and reading, contact ids, the
// login state, and a message going through a user's bot to a reply, against
// a fake Graph API and a fake OpenAI. No network.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-meta-'));
process.env.STORAGE_DIR = path.join(dir, 'bot');
process.env.OPENAI_API_KEY = 'test';
process.env.TENANT_MODE = '1';
process.env.TENANT_ID = '1';
process.env.MASTER_DB_PATH = path.join(dir, 'master.db');
process.env.INTERNAL_SECRET = 'internal';
process.env.SESSION_SECRET = 'meta-test-session-secret-0123456789abcdef';
process.env.LOG_LEVEL = 'silent';

const master = await import('../master.js');
master.openMasterDb(process.env.MASTER_DB_PATH);
const me = master.createUser({ email: 'shop@test.local', name: 'Shop', password: 'secret123', credit: 1 });
const other = master.createUser({ email: 'other@test.local', name: 'Other', password: 'secret123', credit: 1 });
assert.equal(Number(me.id ?? me), 1, 'the bot under test is user 1');

const db = await import('../db.js');
const { openai } = await import('../ai.js');
const pipeline = await import('../pipeline.js');
const { encryptSecret } = await import('../secrets.js');
const ids = await import('../platforms/ids.js');
const graphLib = await import('../meta/graph.js');
const service = await import('../meta/service.js');
const { signState, readState, mountMeta } = await import('../meta/gatewayRoutes.js');
const { default: express } = await import('express');

// The gateway's webhook routes on a throwaway server.
const handed = [];
const silent = { info() {}, warn() {}, debug() {}, error() {} };
const gw = express();
mountMeta(gw, {
  requireUser: (req, res) => res.sendStatus(401),
  currentUser: () => null,
  canHaveBot: () => true,
  sendToBot: async (userId, method, pathname, payload) => handed.push({ userId, pathname, payload }),
  publicUrl: () => 'https://sheuli.test',
  stateSecret: 'state',
  log: silent,
  env: { META_APP_ID: '1', META_APP_SECRET: 'app-secret', META_VERIFY_TOKEN: 'verify-me' }
});
const server = gw.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const signed = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', 'app-secret').update(body).digest('hex')}` },
  body
});

openai.chat.completions.create = async () => ({ choices: [{ message: { content: 'AI reply' } }], usage: { prompt_tokens: 10, completion_tokens: 3 } });
pipeline.setPipelineTiming({ burstDelay: () => 5, sleep: async () => {} });
for (const [k, v] of Object.entries({ autoReplyEnabled: true, mode: 'manual', draftMode: false, voiceReplyMode: 'text', rateLimitPerHour: 0, costLimitDaily: 100 })) {
  db.setSetting(k, v);
}

// A fake Graph API that records what is sent.
const calls = [];
const fakeFetch = async (url, init = {}) => {
  const u = new URL(url);
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ method: init.method || 'GET', path: u.pathname, token: u.searchParams.get('access_token'), body });
  const json = /\/\d+$/.test(u.pathname) && (init.method || 'GET') === 'GET' ? { first_name: 'Rahim', last_name: 'Uddin' } : { ok: true };
  return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
};
service.setMetaGraph(graphLib.createGraph({ fetchImpl: fakeFetch, base: 'https://graph.test/v21.0' }));

master.saveMetaPage({ pageId: '111', userId: 1, pageName: 'My Shop', igId: '999', igUsername: 'myshop', pageToken: encryptSecret('PAGE-TOKEN') });
master.saveMetaPage({ pageId: '222', userId: Number(other.id ?? other), pageName: 'Not mine', pageToken: encryptSecret('OTHER-TOKEN') });

const sends = () => calls.filter((c) => c.method === 'POST' && c.path.endsWith('/messages') && c.body?.message);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function settle() {
  await service.metaSettled();
  for (let i = 0; i < 400 && pipeline.isBusy(); i += 1) await wait(5);
}
const event = (extra = {}) => ({
  platform: 'messenger', accountId: '111', senderId: '5001', mid: `m.${crypto.randomUUID()}`, timestamp: Date.now(),
  echo: false, deleted: false, text: 'Price koto?', attachments: [], ...extra
});

await runCases('Meta', {
  'comments are read from the webhook, hidden or answered once': async () => {
    const comments = await import('../meta/comments.js');
    const body = {
      object: 'page',
      entry: [{ id: '111', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'p_1', post_id: '111_9', parent_id: '111_9', from: { id: '700', name: 'Rina' }, message: 'price koto?', created_time: Math.floor(Date.now() / 1000) } }] }]
    };
    const [read] = graphLib.readWebhook(body);
    assert.deepEqual([read.type, read.commentId, read.isReply, read.text], ['comment', 'p_1', false, 'price koto?']);
    const [insta] = graphLib.readWebhook({ object: 'instagram', entry: [{ id: '999', time: Math.floor(Date.now() / 1000), changes: [{ field: 'comments', value: { id: 'ig1', text: 'nice', from: { id: '5', username: 'a' }, media: { id: 'm' } } }] }] });
    assert.deepEqual([insta.platform, insta.commentId, insta.postId], ['instagram', 'ig1', 'm']);

    master.setAccountType(1, 'business');
    const send = async (extra) => {
      calls.length = 0;
      service.receiveMetaEvents([{ ...read, ...extra }]);
      await service.metaSettled();
      return calls.filter((c) => c.method === 'POST').map((c) => c.path.replace('/v21.0/', ''));
    };
    assert.deepEqual(await send({ commentId: 'p_off' }), []);
    comments.saveCommentSettings({ replyEnabled: true, mode: 'both', hideLinks: true, blockedWords: 'fraud, বাজে' });
    assert.deepEqual(await send({}), ['111/messages', 'p_1/comments']);
    assert.deepEqual(await send({}), []);
    assert.deepEqual(await send({ commentId: 'p_2' }), []);
    assert.deepEqual(await send({ commentId: 'p_3', senderId: '701', isReply: true }), []);
    assert.deepEqual(await send({ commentId: 'p_4', senderId: '111' }), []);
    assert.deepEqual(await send({ commentId: 'p_5', senderId: '702', text: 'see www.spam.xyz' }), ['p_5']);
    assert.deepEqual(await send({ commentId: 'p_6', senderId: '703', text: 'এটা বাজে', isReply: true }), ['p_6']);
    assert.equal(comments.hideReason('fraudulent is another word'), null);
    assert.deepEqual(comments.listComments().map((c) => c.action), ['hidden', 'hidden', 'replied']);
    master.setAccountType(1, 'personal');
  },
  'signature check accepts only the right HMAC'() {
    const raw = Buffer.from('{"object":"page"}');
    const good = `sha256=${crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex')}`;
    assert.equal(graphLib.validSignature(raw, good, 'app-secret'), true);
    assert.equal(graphLib.validSignature(raw, good, 'other-secret'), false);
    assert.equal(graphLib.validSignature(raw, 'sha256=00', 'app-secret'), false);
    assert.equal(graphLib.validSignature(raw, undefined, 'app-secret'), false);
  },

  'webhook bodies become events for Messenger and Instagram'() {
    const page = graphLib.readWebhook({
      object: 'page',
      entry: [{ id: '111', messaging: [{ sender: { id: '5001' }, timestamp: 1, message: { mid: 'a', text: ' hi ' } }, { sender: { id: '5001' }, read: {} }] }]
    });
    assert.deepEqual(page.map((e) => [e.platform, e.accountId, e.senderId, e.text]), [['messenger', '111', '5001', 'hi']]);
    const ig = graphLib.readWebhook({
      object: 'instagram',
      entry: [{ id: '999', messaging: [{ sender: { id: '7' }, timestamp: 1, message: { mid: 'b', attachments: [{ type: 'image', payload: { url: 'https://x/y.jpg' } }] } }] }]
    });
    assert.equal(ig[0].platform, 'instagram');
    assert.equal(graphLib.describeMetaMessage(ig[0]).kind, 'image');
    assert.deepEqual(graphLib.readWebhook({ object: 'user', entry: [] }), []);
  },

  'contact ids carry the channel and the page'() {
    const id = ids.metaContactId('instagram', '999', '7');
    assert.equal(id, 'ig:999:7');
    assert.equal(ids.platformOf(id), 'instagram');
    assert.equal(ids.platformOf('fb:111:5'), 'messenger');
    assert.equal(ids.platformOf('8801700000000@c.us'), 'whatsapp');
    assert.deepEqual(ids.parseMetaContactId('fb:111:5'), { platform: 'messenger', accountId: '111', senderId: '5' });
    assert.equal(ids.parseMetaContactId('fb:111'), null);
    assert.match(ids.platformSql('id', 'whatsapp'), /NOT LIKE 'fb:%'/);
  },

  'login state is signed, tied to the user and expires'() {
    const state = signState(1, 'secret', 1000);
    assert.equal(readState(state, 'secret', 2000), 1);
    assert.equal(readState(state, 'wrong', 2000), null);
    assert.equal(readState(state.replace(/^1\./, '2.'), 'secret', 2000), null);
    assert.equal(readState(state, 'secret', 1000 + 11 * 60 * 1000), null);
  },

  async 'a Messenger message gets an AI reply through the page'() {
    calls.length = 0;
    assert.equal(service.receiveMetaEvents([event()]), 1);
    await settle();
    const [sent] = sends();
    assert.ok(sent, 'a reply was sent');
    assert.equal(sent.path, '/v21.0/111/messages');
    assert.equal(sent.token, 'PAGE-TOKEN');
    assert.deepEqual(sent.body.recipient, { id: '5001' });
    assert.equal(sent.body.message.text, 'AI reply');
    const contact = db.getContact('fb:111:5001');
    assert.equal(contact.name, 'Rahim Uddin');
  },

  async 'an Instagram message replies through the linked page'() {
    calls.length = 0;
    service.receiveMetaEvents([event({ platform: 'instagram', accountId: '999', senderId: '42' })]);
    await settle();
    const [sent] = sends();
    assert.equal(sent?.path, '/v21.0/111/messages');
    assert.deepEqual(sent.body.recipient, { id: '42' });
  },

  async 'echoes, repeats, old messages and other users’ pages are not answered'() {
    calls.length = 0;
    const repeated = event();
    const accepted = service.receiveMetaEvents([
      event({ echo: true }),
      repeated,
      { ...repeated },
      event({ timestamp: Date.now() - 60 * 60 * 1000 }),
      event({ accountId: '222' })
    ]);
    assert.equal(accepted, 4, 'the other user’s page is dropped at once');
    await settle();
    assert.equal(sends().length, 1, 'only the first copy of the new message is answered');
  },

  async 'webhook verification answers the challenge only for the right token'() {
    for (const p of ['/api/webhooks/messenger', '/api/meta/webhook']) {
      const ok = await fetch(`${base}${p}?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`);
      assert.equal(ok.status, 200);
      assert.equal(await ok.text(), '12345');
    }
    const bad = await fetch(`${base}/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`);
    assert.equal(bad.status, 403);
  },

  async 'webhook posts need a valid signature and reach only the page owner’s bot'() {
    handed.length = 0;
    const body = JSON.stringify({ object: 'page', entry: [{ id: '111', messaging: [{ sender: { id: '9' }, timestamp: Date.now(), message: { mid: 'x1', text: 'hello' } }] }, { id: '404', messaging: [{ sender: { id: '9' }, timestamp: 1, message: { mid: 'x2', text: 'nobody' } }] }] });
    const unsigned = await fetch(`${base}/api/webhooks/messenger`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(unsigned.status, 403);
    const forged = await fetch(`${base}/api/webhooks/messenger`, { ...signed(body), body: body.replace('hello', 'evil') });
    assert.equal(forged.status, 403);
    const res = await fetch(`${base}/api/webhooks/messenger`, signed(body));
    assert.equal(res.status, 200);
    await wait(20);
    assert.equal(handed.length, 1);
    assert.equal(handed[0].userId, 1);
    assert.equal(handed[0].pathname, '/api/meta-internal/events');
    assert.deepEqual(handed[0].payload.events.map((e) => e.text), ['hello']);
  },

  'status lists only this user’s pages, without tokens'() {
    const status = service.metaStatus();
    assert.deepEqual(status.pages.map((p) => p.id), ['111']);
    assert.equal(JSON.stringify(status).includes('TOKEN'), false);
  }
});

await service.metaSettled();
server.close();
master.closeMasterDb();
