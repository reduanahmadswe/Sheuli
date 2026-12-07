// The Knowledge Base prompt, products added by hand, invoices, the chat
// behaviour settings and the website widget. Fake OpenAI, no outside network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import httpProxy from 'http-proxy';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-extras-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  OPENAI_API_KEY: 'test',
  TENANT_MODE: '1',
  TENANT_ID: '1',
  MASTER_DB_PATH: path.join(tmp, 'master.db'),
  LOG_LEVEL: 'silent'
});

const master = await import('../master.js');
master.openMasterDb(process.env.MASTER_DB_PATH);
master.createUser({ email: 'shop@example.com', name: 'Shop', password: 'secret123', credit: 5, accountType: 'business' });

const db = await import('../db.js');
const { selectKnowledge, personaContext } = await import('../knowledgeBase.js');
const catalog = await import('../catalog.js');
const { saveProduct, deleteProduct, saveImage, imagePath } = await import('../productStore.js');
const { catalogContext, resolveProduct } = await import('../productSearch.js');
const { unitPriceFor } = await import('../productForm.js');
const invoices = await import('../invoices.js');
const { openai } = await import('../ai.js');
const pipeline = await import('../pipeline.js');
await import('../platforms/widget.js');
const { default: widgetRoutes } = await import('../routes/widget.js');
const { default: widgetPublic, originAllowed } = await import('../routes/widgetPublic.js');
const { default: knowledgeRoutes } = await import('../routes/knowledge.js');
const { default: chatsRoutes } = await import('../routes/chats.js');
const { mountWidget } = await import('../widgetGateway.js');
const { audience } = await import('../broadcast.js');

const asked = [];
openai.chat.completions.create = async (request) => {
  asked.push(request);
  if (Array.isArray(request.messages[0].content)) {
    return { choices: [{ message: { content: 'A tiny sample image' } }], usage: {} };
  }
  return { choices: [{ message: { content: 'Ji, ache. [[ASK_OWNER: delivery date]]' } }], usage: { prompt_tokens: 100, completion_tokens: 10 } };
};
pipeline.setPipelineTiming({ burstDelay: () => 5, sleep: async () => {} });

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));

// The bot, and a gateway in front of it as in production.
const bot = express();
bot.use('/widget', widgetPublic);
bot.use(express.json());
bot.use('/api/widget', widgetRoutes);
bot.use('/api/knowledge', knowledgeRoutes);
bot.use('/api/chats', chatsRoutes);
const botServer = http.createServer(bot);
const botUrl = await listen(botServer);

const gateway = express();
const forwarded = [];
const proxy = httpProxy.createProxyServer({ xfwd: true });
proxy.on('proxyReq', (proxyReq) => forwarded.push(proxyReq.getHeaders()));
mountWidget(gateway, { botFor: (id) => (id === 1 ? { proc: true, ready: true, port: botServer.address().port } : null), proxy });
const gatewayServer = http.createServer(gateway);
const gatewayUrl = await listen(gatewayServer);

const call = async (url, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
};
const settle = async (check) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(check(), 'timed out');
};

let widgetId = '';
const SHOP = { origin: 'https://www.myshop.com' };
const VISITOR = 'a'.repeat(32);

await runCases('shop extras', {
  'small knowledge is sent whole, large knowledge only where it fits the question': () => {
    const small = { faq: 'Open 10-6', delivery: 'Dhaka 60 taka' };
    assert.match(selectKnowledge(small, 'hi'), /Open 10-6[\s\S]*Dhaka 60/);
    const filler = Array.from({ length: 12 }, (_, i) => `Question ${i} about warranty paperwork ${'x'.repeat(300)}`).join('\n\n');
    const large = { faq: filler, delivery: 'Dhaka 60 taka, outside 120 taka' };
    const picked = selectKnowledge(large, 'delivery charge koto?', '', 1000);
    assert.match(picked, /outside 120/);
    assert.ok(picked.length < 1200);
    assert.match(personaContext({ persona: 'You are Mina' }), /You are Mina/);
    assert.equal(personaContext({}), '');
  },
  'the knowledge routes save a section and refuse unknown ones': async () => {
    assert.equal((await call(`${botUrl}/api/knowledge/delivery`, { method: 'PUT', body: { content: 'Dhaka 60 taka' } })).data.delivery, 'Dhaka 60 taka');
    assert.equal((await call(`${botUrl}/api/knowledge/nonsense`, { method: 'PUT', body: { content: 'x' } })).status, 400);
  },
  'a product added by hand sells each variation, with offer and bulk prices': () => {
    const id = saveProduct({
      name: 'Premium T-Shirt', description: 'Cotton', price: '600', regularPrice: '700', flashPrice: '550', freeDelivery: true, tags: 'summer, cotton',
      variations: [{ color: 'Black', size: 'L', stock: '4' }, { color: 'White', size: 'M', stock: '0', price: '500' }],
      discounts: [{ minQty: '3', price: '520' }]
    });
    const items = catalog.listProducts();
    assert.deepEqual(items.map((p) => [p.name, p.price, p.inStock]), [['Premium T-Shirt (Black / L)', 550, true], ['Premium T-Shirt (White / M)', 500, false]]);
    assert.equal(unitPriceFor(items[0], 3), 520);
    assert.equal(unitPriceFor(items[0], 1), 550);
    assert.equal(unitPriceFor(items[1], 3), 500, 'a bulk price never raises a cheaper one');
    assert.equal(resolveProduct(items, items[0].name).product.name, items[0].name);
    assert.match(catalogContext(items, { message: 'black t-shirt dam?' }), /regular price ৳700[\s\S]*3\+ pieces: ৳520[\s\S]*FREE delivery/);
    assert.equal(catalog.listCatalog()[0].quantity, 4);
    assert.throws(() => saveProduct({ name: 'x', description: 'y', price: 'abc', stock: '1' }), /number/);
    assert.ok(id);
  },
  'an import keeps products added by hand; removing the list clears all and their photos': () => {
    const photo = saveImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]));
    const id = saveProduct({ name: 'Mug', description: 'Ceramic', price: 200, stock: 3, images: [photo, '../../etc/passwd'] });
    catalog.importFile(Buffer.from('name,price\nPen,10\n'), 'p.csv');
    assert.deepEqual(catalog.listCatalog().map((p) => p.name).sort(), ['Mug', 'Pen', 'Premium T-Shirt']);
    assert.deepEqual(catalog.listCatalog().find((p) => p.name === 'Mug').images, [photo]);
    assert.throws(() => imagePath('../secret'), /not found/);
    deleteProduct(id);
    assert.throws(() => imagePath(photo), /not found/);
    catalog.clearCatalog();
    assert.equal(catalog.countProducts(), 0);
  },
  'an invoice adds up and is sent to a chat that exists': async () => {
    db.upsertContact({ id: 'tg:5', name: 'Rahim', number: null });
    invoices.saveInvoiceSettings({ prefix: 'INV', footer: 'Thanks' });
    const made = invoices.createInvoice({ customer: { name: 'Rahim' }, items: [{ name: 'Shirt', quantity: 2, rate: 550 }], discount: 60, delivery: 60 });
    assert.deepEqual([made.number, made.subtotal, made.total], ['INV-1001', 1100, 1100]);
    await assert.rejects(() => invoices.sendInvoice(made.id, 'tg:999', async () => ({ ok: true })), /Choose/);
    await assert.rejects(() => invoices.sendInvoice(made.id, 'tg:5', async () => ({ ok: false, status: 409, error: 'Not connected' })), /Not connected/);
    let text = '';
    const sent = await invoices.sendInvoice(made.id, 'tg:5', async (to, body) => ((text = body), { ok: true }));
    assert.ok(sent.sentAt);
    assert.match(text, /INV-1001[\s\S]*Shirt × 2 = ৳1,100[\s\S]*Total: ৳1,100[\s\S]*Thanks/);
    assert.throws(() => invoices.createInvoice({ customer: { name: 'x' }, items: [] }), /1 to 20/);
  },
  'only the allowed domains may use the widget': () => {
    assert.equal(originAllowed('https://www.myshop.com', 'myshop.com'), true);
    assert.equal(originAllowed('https://evilmyshop.com', 'myshop.com'), false);
    assert.equal(originAllowed('https://evil.com', 'localhost, myshop.com'), false);
    assert.equal(originAllowed('', '*'), false);
  },
  'a website visitor chats through the gateway without logging in': async () => {
    db.setSetting('autoReplyEnabled', true);
    db.setSetting('welcomeMessage', 'Welcome to My Shop');
    db.setSetting('holdingMessage', 'We will tell you shortly.');
    assert.equal((await call(`${botUrl}/api/widget/connect`, { method: 'POST', body: { name: 'Shop' } })).status, 400);
    widgetId = (await call(`${botUrl}/api/widget/connect`, { method: 'POST', body: { name: 'Shop', domains: 'https://myshop.com/' } })).data.widgetId;
    assert.match(widgetId, /^u1-[a-f0-9]{24}$/);

    const loader = await fetch(`${gatewayUrl}/widget/loader.js`);
    assert.equal(loader.status, 200);
    assert.match(await loader.text(), /data-widget-id/);

    const headers = { ...SHOP, cookie: 'aih=steal', 'x-internal-auth': 'guess' };
    assert.equal((await call(`${gatewayUrl}/widget/config/${widgetId}`, { headers })).status, 200);
    assert.equal(forwarded.at(-1).cookie, undefined);
    assert.equal(forwarded.at(-1)['x-internal-auth'], undefined);
    assert.equal((await call(`${gatewayUrl}/widget/config/${widgetId}`, { headers: { origin: 'https://evil.com' } })).status, 403);
    assert.equal((await call(`${gatewayUrl}/widget/../api/knowledge`)).status, 404);
    assert.equal((await call(`${gatewayUrl}/widget/config/u2-${'0'.repeat(24)}`, { headers })).status, 503);

    const sent = await call(`${gatewayUrl}/widget/message/${widgetId}`, { method: 'POST', headers: SHOP, body: { message: 'delivery kobe?', visitorId: VISITOR } });
    assert.equal(sent.status, 200);
    let history = [];
    for (let i = 0; i < 200 && history.length < 3; i += 1) {
      await new Promise((r) => setTimeout(r, 20));
      history = (await call(`${gatewayUrl}/widget/history/${widgetId}/${VISITOR}`, { headers: SHOP })).data.messages;
    }
    assert.deepEqual(history.map((m) => m.body), ['delivery kobe?', 'Welcome to My Shop', 'We will tell you shortly.']);
    assert.match(JSON.stringify(asked.at(-1).messages), /Dhaka 60 taka/);
  },
  'the owner can answer a website visitor, and broadcasts leave visitors out': async () => {
    const contactId = `web:${widgetId}:${VISITOR}`;
    assert.equal((await pipeline.sendFromDashboard(contactId, 'Owner here')).ok, true);
    await settle(() => db.getRecentConversation(contactId, 10).some((m) => m.body === 'Owner here'));
    assert.ok(!audience({ platform: 'all' }).some((c) => c.id.startsWith('web:')));
    assert.ok(!audience({ platform: 'whatsapp' }).some((c) => c.id.startsWith('web:')));
  },
  'a website visitor can send a photo with a caption and reload both sides of the chat': async () => {
    const visitorId = 'b'.repeat(32);
    const contactId = `web:${widgetId}:${visitorId}`;
    const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=';
    const { saveMedia } = await import('../media.js');
    const { file: welcomePhoto } = saveMedia(Buffer.from(image, 'base64'));
    db.setSetting('welcomeMedia', welcomePhoto);
    const url = `${gatewayUrl}/widget/message/${widgetId}`;
    assert.equal((await call(url, { method: 'POST', headers: SHOP, body: { visitorId, image: 'bm90IGEgcGhvdG8=' } })).status, 415);
    const before = asked.length;
    const sent = await call(url, { method: 'POST', headers: SHOP, body: { visitorId, image, message: 'Eta ache?' } });
    assert.equal(sent.status, 200);
    await settle(() => db.getRecentConversation(contactId).some((row) => row.media === welcomePhoto));
    assert.match(asked[before].messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
    await settle(() => asked.length > before + 1);
    assert.equal(asked[before + 1].messages.at(-1).content, '[Image: A tiny sample image] Eta ache?');
    const history = await call(`${gatewayUrl}/widget/history/${widgetId}/${visitorId}`, { headers: SHOP });
    const uploaded = history.data.messages.find((row) => row.direction === 'in');
    assert.equal(uploaded.body, 'Eta ache?');
    assert.match(uploaded.media, /\.png$/);
    assert.equal(history.data.messages.find((row) => row.media === welcomePhoto).body, '');
    for (const file of [uploaded.media, welcomePhoto]) {
      const photo = await fetch(`${gatewayUrl}/widget/media/${widgetId}/${visitorId}/${file}`);
      assert.equal(photo.status, 200);
      assert.equal(photo.headers.get('content-type'), 'image/png');
      assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(image, 'base64'));
      assert.equal((await fetch(`${gatewayUrl}/widget/media/${widgetId}/${VISITOR}/${file}`)).status, 404);
    }
    assert.equal((await fetch(`${botUrl}/api/chats/${encodeURIComponent(contactId)}/photos/${uploaded.media}`)).status, 200);
  }
});

proxy.close();
botServer.close();
gatewayServer.close();
process.exit(process.exitCode || 0);
