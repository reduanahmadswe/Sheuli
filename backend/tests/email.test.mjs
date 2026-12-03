// Business email: connecting Gmail (fake Google), who gets answered and how,
// the safety rules against loops, and the MIME that goes out. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-email-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  OPENAI_API_KEY: 'test',
  TENANT_MODE: '1',
  TENANT_ID: '1',
  MASTER_DB_PATH: path.join(tmp, 'master.db'),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  TOKEN_ENCRYPTION_KEY: 'cd'.repeat(32),
  LOG_LEVEL: 'silent'
});

const master = await import('../master.js');
master.openMasterDb(process.env.MASTER_DB_PATH);
master.createUser({ email: 'shop@example.com', name: 'Shop', password: 'secret123', credit: 5, accountType: 'business' });

const google = await import('../google.js');
const { createGoogleAuth, createGoogleAccountRoutes } = await import('../googleAuth.js');
const { decryptSecret } = await import('../secrets.js');
const db = await import('../db.js');
const email = await import('../email.js');
const parse = await import('../emailParse.js');
const { renderEmail, validateDesign } = await import('../emailTemplate.js');
const { createGmailService } = await import('../services/gmail.js');

let scope = '';
const calls = [];
google.setFetch(async (url, options = {}) => {
  calls.push(`${options.method || 'GET'} ${url}`);
  if (url.includes('/token')) return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope }));
  if (url.includes('userinfo')) return new Response(JSON.stringify({ sub: 'g1', email: 'shop@gmail.com', email_verified: true }));
  if (url.includes('/messages/send')) return new Response(JSON.stringify({ id: 'out' }));
  if (url.includes('/messages?')) return new Response(JSON.stringify({ messages: [{ id: 'b' }, { id: 'a' }] }));
  return new Response('{}');
});

const app = express();
app.use(cookieParser('test'));
const currentUser = () => master.getUserById(1);
app.use('/api/auth', createGoogleAuth({ cookieName: 'uid', cookieOptions: () => ({ signed: true, path: '/', sameSite: 'lax', maxAge: 100000 }), currentUser, freeCredit: 0, adminEmail: 'boss@example.com' }));
app.use('/api/account', (req, res, next) => { req.user = currentUser(); next(); }, createGoogleAccountRoutes({}));
const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
async function connect() {
  const start = await fetch(`${base}/api/auth/google?intent=gmail`, { redirect: 'manual' });
  const url = new URL(start.headers.get('location'), base);
  const cookie = start.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const done = await fetch(`${base}/api/auth/google/callback?code=c&state=${url.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie } });
  return { asked: url.searchParams.get('scope'), to: done.headers.get('location') };
}

// ── A fake mailbox and writer for the channel ──
const T = Date.parse('2030-01-01T00:00:00Z');
const inbox = new Map();
const sent = [];
let failSend = false;
const mailbox = {
  connection: () => ({ google_email: 'shop@gmail.com', connected_at: '2029-12-31 00:00:00' }),
  connected: () => true,
  listNew: async () => [...inbox.keys()],
  get: async (id) => inbox.get(id),
  send: async (mime, threadId) => {
    if (failSend) throw new Error('boom');
    sent.push({ mime, threadId });
  }
};
let writes = 0;
const channel = email.createEmailChannel({
  gmail: () => mailbox,
  write: async () => { writes += 1; return { reply: 'Cotton Panjabi is 1250 taka.', model: 'gpt-4o-mini', promptTokens: 10, cachedTokens: 0, completionTokens: 5 }; }
});
function arrive(id, from, headers = {}, { labels = ['INBOX'], at = T, text = 'What is the price?' } = {}) {
  inbox.set(id, {
    id, threadId: `t-${id}`, labelIds: labels, internalDate: String(at),
    payload: {
      mimeType: 'text/plain',
      headers: Object.entries({ From: from, Subject: 'Price', 'Message-ID': `<${id}@x>`, ...headers }).map(([name, value]) => ({ name, value })),
      body: { data: Buffer.from(text).toString('base64url') }
    }
  });
}
const row = (id) => db.getDb().prepare('SELECT * FROM email_messages WHERE id = ?').get(id);

await runCases('email', {
  'connecting asks only to read and send, and needs both': async () => {
    scope = `openid email ${google.GMAIL_READ_SCOPE}`;
    const partial = await connect();
    assert.equal(partial.to, '/email?error=gmail_scope');
    assert.doesNotMatch(partial.asked, /gmail\.modify|mail\.google\.com/);
    scope = `openid email ${google.GMAIL_READ_SCOPE} ${google.GMAIL_SEND_SCOPE}`;
    assert.equal((await connect()).to, '/email?google=connected');
    const saved = master.getGmailConnection(1);
    assert.notEqual(saved.refresh_token, 'rt');
    assert.equal(decryptSecret(saved.refresh_token), 'rt');
  },
  'the Gmail service lists oldest first and sends in the thread': async () => {
    const service = createGmailService({ userId: 1 });
    assert.deepEqual(await service.listNew(0), ['a', 'b']);
    await service.send('Subject: x', 't1');
    assert.match(calls.at(-1), /POST .*messages\/send/);
  },
  'disconnecting forgets the tokens': async () => {
    await fetch(`${base}/api/account/gmail`, { method: 'DELETE' });
    assert.equal(master.getGmailConnection(1), null);
  },
  'by default a reply waits for approval, then goes out designed and threaded': async () => {
    arrive('m1', '"Rahim" <rahim@example.com>');
    await channel.check();
    assert.deepEqual([row('m1').status, sent.length], ['draft', 0]);
    await channel.send('m1', 'Edited answer');
    assert.equal(row('m1').status, 'sent');
    assert.equal(sent[0].threadId, 't-m1');
    assert.match(sent[0].mime, /To: "Rahim" <rahim@example\.com>\r\nSubject: Re: Price\r\nIn-Reply-To: <m1@x>/);
    assert.doesNotMatch(sent[0].mime, /Auto-Submitted/);
    await assert.rejects(channel.send('m1', 'again'), /already handled/);
    inbox.clear();
  },
  'robots, lists, own and old mail are never answered': async () => {
    const before = writes;
    arrive('r1', 'no-reply@bank.com');
    arrive('r2', 'a@list.com', { 'List-Unsubscribe': '<x>' });
    arrive('r3', 'b@x.com', { 'Auto-Submitted': 'auto-replied' });
    arrive('r4', 'c@x.com', {}, { labels: ['INBOX', 'CATEGORY_PROMOTIONS'] });
    arrive('r5', 'shop@gmail.com');
    arrive('r6', 'd@x.com', {}, { at: Date.parse('2029-01-01T00:00:00Z') });
    await channel.check();
    assert.equal(writes, before);
    for (const id of inbox.keys()) assert.equal(row(id).status, 'skipped', id);
    inbox.clear();
  },
  'rules: block, ignore and auto, the exact address first': async () => {
    email.saveRule({ pattern: '@bad.com', action: 'block' });
    email.saveRule({ pattern: '@vip.com', action: 'auto' });
    email.saveRule({ pattern: 'quiet@vip.com', action: 'ignore' });
    assert.throws(() => email.saveRule({ pattern: 'nonsense', action: 'auto' }));
    const before = { writes, sent: sent.length };
    arrive('b1', 'x@mail.bad.com', { 'Reply-To': 'someone@vip.com' });
    arrive('i1', 'quiet@vip.com');
    arrive('a1', 'boss@vip.com');
    await channel.check();
    assert.deepEqual([row('b1').status, row('b1').body, row('i1').status, row('a1').status], ['blocked', '', 'ignored', 'sent']);
    assert.deepEqual([writes - before.writes, sent.length - before.sent], [1, 1]);
    assert.match(sent.at(-1).mime, /Auto-Submitted: auto-replied/);
    assert.ok(!email.listMessages().some((m) => m.id === 'b1'));
    inbox.clear();
  },
  'automatic replies stop at the limit and at a foreign reply address': async () => {
    const before = sent.length;
    for (let i = 0; i < 5; i += 1) arrive(`l${i}`, 'loop@vip.com');
    arrive('rt', 'someone@vip.com', { 'Reply-To': 'other@vip.com' });
    await channel.check();
    assert.equal(sent.length - before, email.AUTO_PER_SENDER_PER_DAY);
    assert.deepEqual([row('l4').status, row('l4').reason, row('rt').reason], ['draft', 'limit', 'reply_to']);
    inbox.clear();
  },
  'a failed send is kept as a draft and never retried by itself': async () => {
    failSend = true;
    arrive('f1', 'new@vip.com');
    await channel.check();
    assert.deepEqual([row('f1').status, row('f1').reason], ['draft', 'send_failed']);
    failSend = false;
    const before = sent.length;
    await channel.check();
    assert.equal(sent.length, before);
    inbox.clear();
  },
  'switched off, nothing is read; switched on, older mail stays unanswered': async () => {
    email.saveEmailSettings({ enabled: false });
    arrive('o1', 'late@x.com');
    await channel.check();
    assert.equal(row('o1'), undefined);
    email.saveEmailSettings({ enabled: true }, T + 1000);
    await channel.check();
    assert.equal(row('o1').status, 'skipped');
    inbox.clear();
  },
  'a sender cannot add headers, and the design cannot carry markup': async () => {
    const mime = parse.buildMime({ from: 'a@b.com', to: 'c@d.com', toName: 'x\r\nBcc: evil@x.com', subject: 'বাংলা\r\nBcc: evil@x.com', text: 't', html: 'h', inReplyTo: '<1>\r\nBcc: e@x.com' });
    assert.doesNotMatch(mime, /^Bcc:/m);
    assert.match(mime, /Subject: =\?UTF-8\?B\?/);
    const out = renderEmail({ design: validateDesign({ signature: '<script>1</script>' }), body: '<img src=x onerror=1>' });
    assert.doesNotMatch(out.html, /<script|<img src=x/);
    assert.throws(() => validateDesign({ logoUrl: 'javascript:alert(1)' }));
    assert.throws(() => validateDesign({ color: 'red;x' }));
  },
  'only what the sender wrote this time is read': async () => {
    assert.equal(parse.stripQuoted('Yes please\n\nOn Mon, 1 Jan 2030 Shop <s@x.com> wrote:\n> old'), 'Yes please');
    assert.deepEqual(parse.parseAddress('=?UTF-8?B?4Kaw4Ka54Ka/4Kau?= <R@X.com>'), { email: 'r@x.com', name: 'রহিম' });
  }
});
server.close();
process.exit(process.exitCode || 0);
