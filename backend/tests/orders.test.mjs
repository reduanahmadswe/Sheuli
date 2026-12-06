// A business account end to end: Google Sheets (against a fake Google), the
// dashboard routes, the AI tool calls (fake OpenAI), taking an order through
// the shared pipeline, telling the owner, and charging credit. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-orders-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  OPENAI_API_KEY: 'test',
  TENANT_MODE: '1',
  TENANT_ID: '1',
  MASTER_DB_PATH: path.join(tmp, 'master.db'),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  TOKEN_ENCRYPTION_KEY: 'ef'.repeat(32),
  LOG_LEVEL: 'silent'
});

const master = await import('../master.js');
master.openMasterDb(process.env.MASTER_DB_PATH);
const owner = master.createUser({ email: 'shop@example.com', name: 'Shop', password: 'secret123', credit: 5, accountType: 'business' });
assert.equal(owner.id, 1);

const google = await import('../google.js');
const { encryptSecret } = await import('../secrets.js');
const db = await import('../db.js');
const catalog = await import('../catalog.js');
const orders = await import('../orders.js');
const { shopFor } = await import('../shop.js');
const { openai, generateReply } = await import('../ai.js');
const pipeline = await import('../pipeline.js');
const registry = await import('../platforms/registry.js');
const { createGoogleAuth, createGoogleAccountRoutes } = await import('../googleAuth.js');
const { default: catalogRoutes } = await import('../routes/catalog.js');
const { default: ordersRoutes } = await import('../routes/orders.js');

// ── Fake Google ──
const json = (status, body) => new Response(JSON.stringify(body), { status });
const sheet = { tabs: ['Products'], rows: [], appended: [], status: 200, calls: [], scope: '' };
google.setFetch(async (url, options = {}) => {
  const u = new URL(url);
  if (u.pathname === '/token') return json(200, { access_token: 'fresh', refresh_token: 'rt', expires_in: 3600, scope: sheet.scope });
  if (u.hostname === 'openidconnect.googleapis.com') return json(200, { sub: 'g1', email: 'shop@example.com', email_verified: true });
  if (u.pathname === '/revoke') {
    sheet.calls.push('revoke');
    return json(200, {});
  }
  sheet.calls.push(`${options.method} ${decodeURIComponent(u.pathname)}${u.search}`);
  if (sheet.status !== 200) return json(sheet.status, { error: { message: 'nope' } });
  if (u.pathname.endsWith(':batchUpdate')) {
    sheet.tabs.push(JSON.parse(options.body).requests[0].addSheet.properties.title);
    return json(200, {});
  }
  if (u.pathname.endsWith(':append')) {
    sheet.appended.push(...JSON.parse(options.body).values);
    return json(200, {});
  }
  if (u.pathname.includes('/values/')) return json(200, { values: sheet.rows });
  return json(200, { properties: { title: 'Shop list' }, sheets: sheet.tabs.map((title) => ({ properties: { title } })) });
});
const SHEET_ID = 'a'.repeat(30);
const LINK = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`;
const connectSheets = (scope = google.SHEETS_READ_SCOPE) =>
  master.saveSheetsConnection(1, {
    googleEmail: 'shop@example.com',
    accessToken: encryptSecret('at'),
    refreshToken: encryptSecret('rt'),
    expiresAt: Date.now() + 3600_000,
    scope: `openid email ${scope}`
  });
const baseRows = () => [
  ['নাম', 'দাম', 'স্টক', 'কোড'],
  ['Jamdani Saree', '2500', '5', 'SR-01'],
  ['Cotton Panjabi', '1200', 'নেই', 'PJ-01']
];

// ── Fake OpenAI: answers from a script ──
const script = [];
const asked = [];
openai.chat.completions.create = async (request) => {
  asked.push(structuredClone(request));
  const next = script.shift() ?? 'AI reply';
  if (next instanceof Error) throw next;
  const message =
    typeof next === 'string'
      ? { content: next }
      : { content: null, tool_calls: [{ id: `call${asked.length}`, type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.args || {}) } }] };
  return { choices: [{ message }], usage: { prompt_tokens: 1000, completion_tokens: 100 } };
};

// ── A stand-in WhatsApp ──
const whatsapp = { sent: [], notes: [], reactions: [], owner: [], failOwner: false };
registry.registerPlatform({
  platform: 'whatsapp',
  isConnected: () => true,
  isPaused: () => false,
  startTyping: async () => Object.assign(async () => {}, { resume: async () => {} }),
  react: async (job, emoji) => whatsapp.reactions.push(emoji),
  sendReply: async (job, text) => whatsapp.sent.push(text),
  sendVoice: async () => {},
  sendAsOwner: async (id, text) => {
    if (whatsapp.failOwner) throw new Error('offline');
    whatsapp.owner.push([id, text]);
  },
  contactIds: async (id) => [id],
  notifyOwner: async (text) => whatsapp.notes.push(text)
});
pipeline.setPipelineTiming({ burstDelay: () => 5, sleep: async () => {} });
for (const [k, v] of Object.entries({ autoReplyEnabled: true, mode: 'manual', voiceReplyMode: 'text', rateLimitPerHour: 0, costLimitDaily: 100 })) db.setSetting(k, v);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function say(chatId, content) {
  await pipeline.receiveMessage({ chatId, contactName: 'Rafi', contactNumber: '8801700000000', content });
  await wait(10);
  for (let i = 0; i < 400 && pipeline.isBusy(); i += 1) await wait(5);
  await wait(20);
}

// ── The dashboard and gateway routes, over HTTP ──
const app = express();
app.use(express.json());
app.use(cookieParser('test'));
const currentUser = (req) => master.getUserById(Number(req.headers['x-user'] || req.signedCookies?.uid)) || null;
app.use('/api/auth', createGoogleAuth({ cookieName: 'uid', cookieOptions: () => ({ signed: true, path: '/' }), currentUser }));
app.use('/api/account', (req, res, next) => { req.user = master.getUserById(1); next(); }, createGoogleAccountRoutes());
app.use('/api/catalog', catalogRoutes);
app.use('/api/orders', ordersRoutes);
const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const http = async (url, options = {}) => {
  const res = await fetch(base + url, {
    method: options.method || 'GET',
    redirect: 'manual',
    headers: { 'Content-Type': options.type || 'application/json', ...options.headers },
    body: options.body && (options.type ? options.body : JSON.stringify(options.body))
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, data: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};

const context = (contactId) => shopFor({ contactId, message: 'saree' });
const incoming = (contactId, body = 'hi') => db.logMessage({ contactId, direction: 'in', body, status: 'received' });
const FULL = { items: [{ product: 'jamdani saree', quantity: 2 }], name: 'Rafi', phone: '০১৭০০-০০০০০০', address: 'Mirpur, Dhaka' };

await runCases('orders', {
  'connecting Sheets is for business accounts, with the smallest scope': async () => {
    const res = await http('/api/auth/google?intent=sheets', { headers: { 'x-user': '1' } });
    const url = new URL(res.headers.get('location'));
    assert.equal(url.searchParams.get('scope'), `openid email ${google.SHEETS_READ_SCOPE}`);
    assert.equal(url.searchParams.get('access_type'), 'offline');
    const person = master.createUser({ email: 'me@example.com', name: 'Me', password: 'secret123' });
    const refused = await http('/api/auth/google?intent=sheets', { headers: { 'x-user': String(person.id) } });
    assert.equal(refused.headers.get('location'), '/account');
  },
  'the callback stores encrypted tokens, only when the permission was given': async () => {
    const run = async (intent, scope) => {
      sheet.scope = scope;
      const start = await http(`/api/auth/google?intent=${intent}`, { headers: { 'x-user': '1' } });
      const state = new URL(start.headers.get('location')).searchParams.get('state');
      const cookie = start.headers.getSetCookie()[0].split(';')[0];
      const done = await http(`/api/auth/google/callback?code=c&state=${state}`, { headers: { 'x-user': '1', cookie } });
      return done.headers.get('location');
    };
    assert.equal(await run('sheets', 'openid email'), '/products?error=sheets_scope');
    assert.equal(await run('sheets_orders', `openid email ${google.SHEETS_READ_SCOPE}`), '/products?error=sheets_scope');
    assert.equal(await run('sheets', `openid email ${google.SHEETS_READ_SCOPE}`), '/products?google=connected');
    assert.doesNotMatch(master.getSheetsConnection(1).refresh_token, /^rt$/);
    assert.equal(catalog.sheetsService().canWrite(), false);
  },
  'a chosen sheet is imported and re-synced; a failure keeps the last list': async () => {
    connectSheets();
    sheet.rows = baseRows();
    const done = await http('/api/catalog/sheet', { method: 'POST', body: { link: LINK } });
    assert.equal(done.data.imported.count, 2);
    assert.equal(done.data.source.tab, 'Products');
    sheet.rows.push(['Gift Box', '300', '9', 'GB']);
    assert.equal(await catalog.syncSheetIfDue(new Date(Date.now() + 60_000)), false);
    assert.equal(await catalog.syncSheetIfDue(new Date(Date.now() + catalog.SYNC_EVERY_MS + 1000)), true);
    assert.equal(catalog.countProducts(), 3);
    sheet.status = 403;
    await assert.rejects(catalog.syncSheet(), /cannot open this sheet/);
    sheet.status = 200;
    assert.equal(catalog.countProducts(), 3);
    assert.match(catalog.getSource().error, /cannot open/);
  },
  'a CSV upload replaces the sheet': async () => {
    const res = await http('/api/catalog/upload?name=list.csv', { method: 'POST', type: 'application/octet-stream', body: 'name,price,stock,sku\nJamdani Saree,2500,5,SR-01\nCotton Panjabi,1200,no,PJ-01\n' });
    assert.equal(res.status, 200);
    assert.deepEqual([res.data.source.type, res.data.products.length], ['file', 2]);
    const bad = await http('/api/catalog/upload?name=a.csv', { method: 'POST', type: 'application/octet-stream', body: 'x\ny' });
    assert.equal(bad.status, 400);
    assert.equal(catalog.countProducts(), 2);
  },
  'a photo of a price list is read into products': async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0]);
    const seen = [];
    catalog.setTableReader(async (media) => {
      seen.push(media.mimetype);
      return { rows: [['Name', 'Price', 'Stock', 'Description', 'SKU', 'Category'], ['Jamdani Saree', '২৫০০', '5', '', 'SR-01', ''], ['Cotton Panjabi', '1200', 'no', '', 'PJ-01', '']] };
    });
    const res = await http('/api/catalog/upload?name=list.jpg', { method: 'POST', type: 'application/octet-stream', body: jpeg });
    assert.equal(res.status, 200);
    assert.deepEqual(seen, ['image/jpeg']);
    assert.deepEqual([res.data.source.fromImage, res.data.imported.count, res.data.products[0].price], [true, 2, 2500]);
    catalog.setTableReader(async () => ({ rows: [] }));
    await assert.rejects(catalog.importImage(jpeg, 'blank.jpg'), /No product list could be read/);
    await assert.rejects(catalog.importImage(Buffer.from('not a picture at all'), 'x.jpg'), /JPG, PNG or WebP/);
    assert.equal(catalog.countProducts(), 2);
  },
  'a customer photo is read with the shop’s product names': async () => {
    const real = openai.chat.completions.create;
    let sent;
    openai.chat.completions.create = async (body) => {
      sent = body;
      return { choices: [{ message: { content: 'looks like Jamdani Saree' } }], usage: {} };
    };
    try {
      const { describeImage } = await import('../ai.js');
      const { imageShopHints } = await import('../shop.js');
      const media = { mimetype: 'image/jpeg', data: 'AA==' };
      await describeImage(media, '', 'Messenger', { productNames: imageShopHints() });
      assert.match(sent.messages[0].content[0].text, /The shop sells: Jamdani Saree; Cotton Panjabi/);
      assert.match(sent.messages[0].content[0].text, /item x quantity/);
      assert.equal(sent.messages[0].content[1].image_url.detail, 'auto');
      await describeImage(media, '', 'WhatsApp');
      assert.equal(sent.messages[0].content[1].image_url.detail, 'low');
    } finally {
      openai.chat.completions.create = real;
    }
  },
  'products reach the prompt; no order tools until ordering is on': async () => {
    asked.length = 0;
    incoming('a@c.us');
    await generateReply({ contactId: 'a@c.us', incomingBody: 'saree dam koto?' });
    const prompt = asked[0].messages.map((m) => m.content).join('\n');
    assert.match(prompt, /PRODUCT FACTS/);
    assert.match(prompt, /Jamdani Saree \| ৳2,500/);
    assert.equal(asked[0].tools, undefined);
  },
  'order settings are validated': async () => {
    assert.equal((await http('/api/orders/settings', { method: 'PUT', body: { enabled: 'yes' } })).status, 400);
    const res = await http('/api/orders/settings', { method: 'PUT', body: { enabled: true, extraFields: ['Delivery time', ''] } });
    assert.deepEqual(orders.orderFields().map((f) => f.label), ['Name', 'Phone number', 'Delivery address', 'Delivery time']);
    assert.equal(res.data.settings.enabled, true);
    await http('/api/orders/settings', { method: 'PUT', body: { extraFields: [] } });
  },
  'an order needs every detail, real products and stock': () => {
    incoming('b@c.us');
    const shop = context('b@c.us');
    const first = shop.run('update_order', { items: [{ product: 'panjabi', quantity: 1 }, { product: 'fridge', quantity: 1 }], phone: '12' });
    assert.equal(first.status, 'incomplete');
    assert.match(first.problems.join('|'), /out of stock.*fridge.*not in the product list.*phone/s);
    const many = shop.run('update_order', { items: [{ product: 'SR-01', quantity: 50 }] });
    assert.match(many.problems.join(), /Only 5/);
    assert.match(shop.run('confirm_order', {}).reason, /not complete/);
  },
  'an order is confirmed only by a later message, at catalog prices': () => {
    incoming('c@c.us');
    const ready = context('c@c.us').run('update_order', { ...FULL, price: 1 });
    assert.equal(ready.status, 'ready');
    assert.match(ready.summary, /Jamdani Saree × 2 @ ৳2,500\nTotal: ৳5,000/);
    assert.match(context('c@c.us').run('confirm_order', {}).reason, /wait for their answer/);
    incoming('c@c.us', 'yes');
    const shop = context('c@c.us');
    assert.match(shop.context, /WAITING FOR CONFIRMATION/);
    assert.equal(shop.run('update_order', FULL).status, 'ready');
    assert.equal(shop.run('confirm_order', {}).status, 'placed');
    assert.equal(orders.listOrders()[0].total, 5000);
    assert.equal(orders.getDraftOrder('c@c.us'), null);
    assert.equal(shop.run('confirm_order', {}).status, 'error');
  },
  'a changed price must be agreed again': () => {
    incoming('d@c.us');
    context('d@c.us').run('update_order', FULL);
    catalog.replaceProducts(catalog.listProducts().map((p) => (p.sku === 'SR-01' ? { ...p, price: 2700 } : p)));
    incoming('d@c.us', 'yes');
    const again = context('d@c.us').run('confirm_order', {});
    assert.equal(again.status, 'ready');
    assert.match(again.summary, /৳5,400/);
    incoming('d@c.us', 'ok');
    assert.equal(context('d@c.us').run('confirm_order', {}).status, 'placed');
  },
  'the whole flow in chat: saved, owner told, added to the sheet, credit charged': async () => {
    connectSheets(google.SHEETS_WRITE_SCOPE);
    sheet.tabs = ['Products'];
    sheet.rows = baseRows();
    await catalog.chooseSheet({ link: LINK });
    orders.saveOrderSettings({ appendToSheet: true });
    whatsapp.sent.length = 0;
    whatsapp.notes.length = 0;
    asked.length = 0;
    const before = master.getBalance(1);

    script.push({ tool: 'update_order', args: { ...FULL, name: '=HYPERLINK(1)' } }, 'Jamdani Saree 2 ta, total 5000. Confirm korben?');
    await say('e@c.us', 'saree 2 ta nibo, address Mirpur');
    assert.equal(asked[1].messages.at(-1).role, 'tool');
    assert.equal(orders.listOrders().filter((o) => o.contactId === 'e@c.us').length, 0);

    script.push({ tool: 'confirm_order' }, 'Order done!');
    // "ok" would normally only get a reaction; with a summary waiting it is a yes.
    await say('e@c.us', 'ok');
    assert.deepEqual(whatsapp.reactions, []);
    // The reply, and then the invoice by itself.
    assert.equal(whatsapp.sent.at(-2), 'Order done!');
    assert.match(whatsapp.sent.at(-1), /Invoice INV-\d+[\s\S]*Total: ৳5,000/);
    const [order] = orders.listOrders();
    assert.deepEqual([order.contactId, order.status, order.total, order.sheetStatus], ['e@c.us', 'new', 5000, 'added']);
    assert.match(whatsapp.notes.join(), new RegExp(`New order #${order.id}`));
    assert.equal(sheet.appended[0][0], 'Order');
    assert.equal(sheet.appended[1][3], '=HYPERLINK(1)');
    assert.ok(sheet.calls.some((c) => c.includes(':append') && c.includes('valueInputOption=RAW')));

    // Four AI calls at gpt-4o-mini prices: 1000 in + 100 out each.
    const expected = 4 * ((1000 / 1e6) * 0.15 + (100 / 1e6) * 0.6);
    assert.ok(Math.abs(before - master.getBalance(1) - expected) < 1e-9);
  },
  'if the AI fails after saving, the customer is still told and the call charged': async () => {
    incoming('f@c.us');
    context('f@c.us').run('update_order', FULL);
    incoming('f@c.us', 'yes');
    script.push({ tool: 'confirm_order' }, new Error('boom'));
    const result = await generateReply({ contactId: 'f@c.us', incomingBody: 'yes confirm please' });
    assert.equal(result.fallback, true);
    assert.match(result.reply, /order #\d+ has been placed/);
    assert.equal(result.promptTokens, 1000);
  },
  'a test chat can never order': async () => {
    asked.length = 0;
    script.push({ tool: 'confirm_order' });
    await generateReply({ contactId: 'test-chat', incomingBody: 'buy saree', allowOrders: false });
    assert.equal(asked[0].tools, undefined);
  },
  'no credit, no reply and no order': async () => {
    master.chargeUsage(1, 100);
    asked.length = 0;
    await say('g@c.us', 'saree nibo');
    assert.equal(asked.length, 0);
    master.addCredit(1, 100);
  },
  'orders move through the dashboard; a failed sheet row can be retried': async () => {
    sheet.status = 500;
    incoming('h@c.us');
    context('h@c.us').run('update_order', FULL);
    incoming('h@c.us', 'yes');
    const placed = context('h@c.us').run('confirm_order', {});
    await wait(50);
    assert.equal(orders.getOrder(placed.orderNumber).sheetStatus, 'failed');
    sheet.status = 200;
    const rows = sheet.appended.length;
    const retried = await http(`/api/orders/${placed.orderNumber}/sheet`, { method: 'POST' });
    assert.equal(retried.data.order.sheetStatus, 'added');
    await http(`/api/orders/${placed.orderNumber}/sheet`, { method: 'POST' });
    assert.equal(sheet.appended.length, rows + 1);
    const moved = await http(`/api/orders/${placed.orderNumber}`, { method: 'PATCH', body: { status: 'delivered' } });
    assert.equal(moved.data.order.status, 'delivered');
    assert.equal((await http(`/api/orders/${placed.orderNumber}`, { method: 'PATCH', body: { status: 'lost' } })).status, 400);
    assert.equal((await http('/api/orders?status=delivered')).data.orders.length, 1);
  },
  'the status can go through shipping, return and refund, with a tracking number': async () => {
    const who = '8801711111111@c.us';
    db.upsertContact({ id: who, name: 'Tania', number: '8801711111111' });
    incoming(who, 'order korbo');
    context(who).run('update_order', FULL);
    incoming(who, 'yes');
    const placed = context(who).run('confirm_order', {});
    const id = orders.getOrder(placed.orderNumber).id;
    const patch = (body) => http(`/api/orders/${id}`, { method: 'PATCH', body });
    whatsapp.owner.length = 0;

    // Off by default: the status changes and nobody is messaged.
    assert.equal(orders.getOrderSettings().notifyCustomer, false);
    let res = await patch({ status: 'processing' });
    assert.equal(res.data.order.status, 'processing');
    assert.equal(res.data.customer.state, 'off');
    assert.equal(whatsapp.owner.length, 0);

    // Every new status is accepted; an unknown one and a bad flag are not.
    for (const status of ['confirmed', 'shipped', 'delivered', 'return_requested', 'returned', 'refunded', 'cancelled', 'new']) {
      assert.equal((await patch({ status })).data.order.status, status);
    }
    assert.equal((await patch({ status: 'lost' })).status, 400);
    assert.equal((await patch({ status: 'shipped', notify: 'yes' })).status, 400);
    assert.equal((await patch({})).status, 400);
    assert.equal((await http('/api/orders/99999', { method: 'PATCH', body: { status: 'shipped' } })).status, 404);
    assert.equal(whatsapp.owner.length, 0);

    // One change can tell the customer even while the setting is off, with courier and tracking.
    res = await patch({ status: 'shipped', courier: 'Steadfast', tracking: ' SF123\n456 ', notify: true });
    assert.equal(res.data.customer.state, 'sent');
    assert.equal(res.data.order.courier, 'Steadfast');
    assert.equal(res.data.order.tracking, 'SF123 456');
    assert.equal(whatsapp.owner.length, 1);
    assert.equal(whatsapp.owner[0][0], who);
    assert.match(whatsapp.owner[0][1], /has been shipped/);
    assert.match(whatsapp.owner[0][1], /Steadfast/);
    assert.match(whatsapp.owner[0][1], /SF123 456/);
    // It is part of the chat history.
    assert.ok(db.getRecentConversation(who, 10).some((m) => m.direction === 'out' && /SF123 456/.test(m.body)));

    // Saving the same thing again says nothing twice.
    assert.equal((await patch({ status: 'shipped', tracking: 'SF123 456', notify: true })).data.customer.state, 'off');
    assert.equal(whatsapp.owner.length, 1);
    // A corrected tracking number on a shipped order is worth a message.
    res = await patch({ tracking: 'SF999', notify: true });
    assert.equal(res.data.customer.state, 'sent');
    assert.match(whatsapp.owner[1][1], /SF999/);

    // With the setting on, every change is sent, in the customer's language; notify: false mutes one.
    orders.saveOrderSettings({ notifyCustomer: true });
    res = await patch({ status: 'delivered' });
    assert.equal(res.data.customer.state, 'sent');
    assert.match(whatsapp.owner[2][1], /delivered/);
    res = await patch({ status: 'returned', notify: false });
    assert.equal(res.data.customer.state, 'off');
    assert.equal(whatsapp.owner.length, 3);
    // "new" is never announced.
    assert.equal((await patch({ status: 'new' })).data.customer.state, 'off');
    incoming(who, 'আমার অর্ডার কই?');
    res = await patch({ status: 'refunded' });
    assert.match(whatsapp.owner.at(-1)[1], /রিফান্ড/);

    // If the chat cannot be reached the owner hears it, and the status still changed.
    whatsapp.failOwner = true;
    res = await patch({ status: 'cancelled' });
    whatsapp.failOwner = false;
    assert.equal(res.data.order.status, 'cancelled');
    assert.equal(res.data.customer.state, 'failed');
    orders.saveOrderSettings({ notifyCustomer: false });

    // The assistant can read the tracking number back to the customer.
    const found = context(who).run('check_order', { order_id: placed.orderNumber });
    assert.equal(found.orders[0].trackingNumber, 'SF999');
    assert.equal(found.orders[0].orderStatus, 'cancelled');
    assert.equal((await http('/api/orders?status=refunded')).data.orders.length, 0);
    assert.equal((await http('/api/orders')).data.counts.cancelled >= 1, true);
  },
  'disconnecting Sheets keeps a shared Calendar grant alive': async () => {
    master.saveCalendarConnection(1, { googleEmail: 'shop@example.com', accessToken: encryptSecret('c'), refreshToken: encryptSecret('cr'), expiresAt: 0, scope: '' });
    sheet.calls.length = 0;
    await http('/api/account/sheets', { method: 'DELETE' });
    assert.equal(master.getSheetsConnection(1), null);
    assert.ok(!sheet.calls.includes('revoke'));
  },
  'the business chooses the order ID and its own rules': async () => {
    const before = orders.getOrderSettings();
    assert.throws(() => orders.saveOrderSettings({ idPrefix: 'bad prefix!' }));
    assert.throws(() => orders.saveOrderSettings({ idStart: 0 }));
    orders.saveOrderSettings({ idPrefix: 'SH-', idStart: '৫০০১', rules: 'Delivery in Dhaka 70 taka.' });
    assert.match(orders.orderRules(), /Delivery in Dhaka 70 taka/);
    const ids = [];
    for (const who of ['8801700000001@c.us', '8801700000002@c.us']) {
      incoming(who);
      context(who).run('update_order', FULL);
      incoming(who, 'yes');
      ids.push(context(who).run('confirm_order', {}).orderNumber);
    }
    assert.deepEqual(ids, ['SH-5001', 'SH-5002']);
    // A returning customer is not asked to type everything again.
    assert.match(orders.draftOrderContext('8801700000001@c.us'), /Details from their last order/);
    assert.match(orders.draftOrderContext('8801799999999@c.us'), /\+8801799999999/);
    // Only the customer's own orders can be looked up.
    assert.equal(context('8801700000001@c.us').run('check_order', { order_id: 'SH-5001' }).status, 'found');
    assert.equal(context('8801700000001@c.us').run('check_order', { order_id: 'SH-5002' }).status, 'not_found');
    orders.saveOrderSettings({ idPrefix: before.idPrefix, idStart: before.idStart, rules: before.rules });
  },
  'a personal account has no products or orders': async () => {
    master.setAccountType(1, 'personal');
    assert.equal((await http('/api/catalog')).status, 403);
    assert.equal((await http('/api/orders')).status, 403);
    assert.equal(shopFor({ contactId: 'a@c.us', message: 'saree' }), null);
    master.setAccountType(1, 'business');
  }
});

server.close();
db.closeDb();
process.exit(process.exitCode || 0);
