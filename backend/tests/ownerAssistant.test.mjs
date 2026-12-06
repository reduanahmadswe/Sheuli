// The owner talking to the assistant in plain words in their own chat: counts
// and changes come from tools (fake OpenAI), customers are messaged only when
// asked, and the assistant's own notes are never answered. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-ownerchat-'));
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
const orders = await import('../orders.js');
const { openai } = await import('../ai.js');
const registry = await import('../platforms/registry.js');
const assistant = await import('../ownerAssistant.js');
const { ownerTypedMessage, runOwnerMessage } = await import('../ownerCommands.js');
const { createSendTracker } = await import('../conversation.js');

const script = [];
const asked = [];
openai.chat.completions.create = async (request) => {
  asked.push(structuredClone(request));
  const next = script.shift() ?? 'ok';
  if (next instanceof Error) throw next;
  const message =
    typeof next === 'string'
      ? { content: next }
      : { content: null, tool_calls: [{ id: `call${asked.length}`, type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.args || {}) } }] };
  return { choices: [{ message }], usage: { prompt_tokens: 1000, completion_tokens: 100 } };
};

const sentToCustomers = [];
registry.registerPlatform({
  platform: 'whatsapp',
  isConnected: () => true,
  isPaused: () => false,
  startTyping: async () => Object.assign(async () => {}, { resume: async () => {} }),
  react: async () => {},
  sendReply: async () => {},
  sendVoice: async () => {},
  sendAsOwner: async (id, text) => sentToCustomers.push([id, text]),
  contactIds: async (id) => [id],
  notifyOwner: async () => {}
});

const items = JSON.stringify([{ name: 'Jamdani Saree', sku: 'SR-01', quantity: 1, unitPrice: 2500 }]);
const fields = JSON.stringify([{ key: 'name', label: 'Name', value: 'Rafi' }]);
let seq = 1000;
function addOrder({ status = 'new', total = 2500, daysAgo = 0, contact = '8801700000001@c.us' } = {}) {
  seq += 1;
  const at = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const info = db.getDb()
    .prepare('INSERT INTO orders (contact_id, contact_name, items, total, fields, status, number, seq, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(contact, 'Rafi', items, total, fields, status, String(seq), seq, at, at);
  return { id: Number(info.lastInsertRowid), number: String(seq) };
}

const ask = async (text, platform = 'whatsapp') => {
  const replies = [];
  const handled = await assistant.runOwnerAssistant(text, { reply: async (t) => replies.push(t), platform });
  return { handled, replies };
};
const lastToolResult = () => JSON.parse(asked.at(-1).messages.findLast((m) => m.role === 'tool').content);
const fresh = () => {
  script.length = 0;
  asked.length = 0;
  sentToCustomers.length = 0;
  assistant.resetOwnerChatState();
};

db.upsertContact({ id: '8801700000001@c.us', name: 'Rafi', number: '8801700000001' });
db.setSetting('autoReplyEnabled', true);
db.setSetting('mode', 'manual');
const today1 = addOrder({ total: 2500 });
const today2 = addOrder({ total: 1200, status: 'confirmed' });
addOrder({ total: 900, status: 'cancelled' });
addOrder({ total: 5000, daysAgo: 3 });

await runCases('owner chat', {
  'orders for today are counted by the database, not the model': async () => {
    fresh();
    script.push({ tool: 'orders_report', args: { period: 'today' } }, 'Aj 3 ta order.');
    const { replies } = await ask('ajke koyta order?');
    assert.deepEqual(replies, ['Aj 3 ta order.']);
    const report = lastToolResult();
    assert.equal(report.orders, 3);
    assert.deepEqual(report.byStatus, { new: 1, confirmed: 1, cancelled: 1 });
    // Cancelled orders are not sales.
    assert.match(report.salesTotal, /3,?700/);
    // The week reaches back three days; "all" has every order.
    script.push({ tool: 'orders_report', args: { period: 'week' } }, 'x');
    await ask('this week?');
    assert.equal(lastToolResult().orders, 4);
    script.push({ tool: 'orders_report', args: { period: 'today', status: 'new' } }, 'x');
    await ask('new orders today?');
    assert.equal(lastToolResult().orders, 1);
  },
  'today’s update covers orders, waiting chats and auto-reply': async () => {
    fresh();
    script.push({ tool: 'today_update' }, 'Update ready.');
    await ask('ajker update ki?');
    const update = lastToolResult();
    assert.equal(update.ordersToday, 3);
    assert.equal(update.newOrdersWaitingForConfirmation >= 1, true);
    assert.equal(update.autoReply, 'on');
    assert.equal(typeof update.messagesReceivedToday, 'number');
  },
  'changing an order from chat saves it; the customer is told only when asked': async () => {
    fresh();
    script.push({ tool: 'update_order_status', args: { order: today1.number, status: 'shipped', courier: 'Steadfast', tracking: 'SF77' } }, 'Done.');
    await ask(`order ${today1.number} shipped, Steadfast SF77`);
    const done = orders.getOrder(today1.id);
    assert.deepEqual([done.status, done.courier, done.tracking], ['shipped', 'Steadfast', 'SF77']);
    assert.equal(lastToolResult().ok, true);
    assert.equal(sentToCustomers.length, 0);
    assert.match(lastToolResult().customerMessage, /not sent/);

    // "Tell them" sends the current status, even though nothing changes.
    script.push({ tool: 'update_order_status', args: { order: today1.number, tell_customer: true } }, 'Told.');
    await ask('customer ke janao');
    assert.equal(sentToCustomers.length, 1);
    assert.match(sentToCustomers[0][1], /shipped/);
    assert.match(sentToCustomers[0][1], /SF77/);
    assert.equal(lastToolResult().customerMessage, 'sent');

    // With the setting on, a change is sent by itself.
    orders.saveOrderSettings({ notifyCustomer: true });
    script.push({ tool: 'update_order_status', args: { order: today1.number, status: 'delivered' } }, 'ok');
    await ask(`${today1.number} delivered`);
    orders.saveOrderSettings({ notifyCustomer: false });
    assert.equal(sentToCustomers.length, 2);
  },
  'an unknown or unclear order or status is refused': async () => {
    fresh();
    script.push({ tool: 'update_order_status', args: { order: '99999', status: 'shipped' } }, 'No such order.');
    await ask('99999 shipped');
    assert.equal(lastToolResult().ok, false);
    script.push({ tool: 'update_order_status', args: { order: today2.number, status: 'lost' } }, 'x');
    await ask('lost');
    assert.equal(lastToolResult().ok, false);
    assert.equal(orders.getOrder(today2.id).status, 'confirmed');
    script.push({ tool: 'update_order_status', args: { order: today2.number } }, 'x');
    await ask('that order');
    assert.equal(lastToolResult().ok, false);
  },
  'auto-reply can be turned off and on in words': async () => {
    fresh();
    script.push({ tool: 'assistant_power', args: { on: false } }, 'Off.');
    await ask('reply bondho koro');
    assert.equal(db.getAllSettings().autoReplyEnabled, false);
    script.push({ tool: 'assistant_power', args: { on: true } }, 'On.');
    await ask('on koro');
    assert.equal(db.getAllSettings().autoReplyEnabled, true);
  },
  'a personal account gets no order tools': async () => {
    assert.deepEqual(assistant.ownerTools(true).map((t) => t.function.name), ['today_update', 'assistant_power', 'orders_report', 'update_order_status']);
    assert.deepEqual(assistant.ownerTools(false).map((t) => t.function.name), ['today_update', 'assistant_power']);
  },
  'the assistant’s own answer coming back is not answered again; floods are cut': async () => {
    fresh();
    script.push('Aj 3 ta order.');
    await ask('orders?');
    const calls = asked.length;
    const echo = await ask('Aj 3 ta order.');
    assert.equal(echo.handled, true);
    assert.deepEqual(echo.replies, []);
    assert.equal(asked.length, calls);
    for (let i = 0; i < 12; i += 1) await ask(`question ${i}`);
    assert.ok(asked.length < calls + 12);
  },
  'no credit means no AI call; the setting can switch the chat off': async () => {
    fresh();
    master.addCredit(1, -100);
    const out = await ask('ajke koyta order?');
    assert.equal(asked.length, 0);
    assert.match(out.replies[0], /Credit/);
    master.addCredit(1, 100);
    db.setSetting('ownerChatEnabled', false);
    const off = await ask('hello');
    assert.equal(off.handled, false);
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm1' }, body: 'hello', type: 'chat' }, createSendTracker()), null);
    // Commands still work.
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm2' }, body: '/on' }, createSendTracker()), '/on');
    db.setSetting('ownerChatEnabled', true);
  },
  'plain words, not media or long notes, reach the assistant; commands still run': async () => {
    fresh();
    const sends = createSendTracker();
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm3' }, body: ' ajke koyta order? ', type: 'chat' }, sends), 'ajke koyta order?');
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm4' }, body: 'x'.repeat(700), type: 'chat' }, sends), null);
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm5' }, body: 'photo', type: 'image' }, sends), null);
    assert.equal(await ownerTypedMessage({ id: { _serialized: 'm6' }, body: '', type: 'chat' }, sends), null);
    const replies = [];
    await runOwnerMessage('/off', { reply: async (t) => replies.push(t) });
    assert.match(replies[0], /OFF/);
    db.setSetting('autoReplyEnabled', true);
    // Failure of the model gives a short apology, not silence.
    script.push(new Error('boom'));
    const failed = await ask('ajke koyta order?');
    assert.equal(failed.replies.length, 1);
  }
});

db.closeDb();
process.exit(process.exitCode || 0);
