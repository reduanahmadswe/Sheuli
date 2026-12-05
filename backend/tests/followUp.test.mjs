// Scheduled customer messages and the follow-up agent. Fake OpenAI and
// channels, no outside network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-followup-'));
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
master.createUser({ email: 'shop@example.com', name: 'Owner', password: 'secret123', credit: 5, accountType: 'business' });

const db = await import('../db.js');
const { openai } = await import('../ai.js');
const { registerPlatform } = await import('../platforms/registry.js');
const f = await import('../followUp.js');

const sent = [];
let online = true;
registerPlatform({
  platform: 'whatsapp',
  isConnected: () => online,
  sendAsOwner: async (id, text) => sent.push([id, text])
});
let answer = 'Apni ki saree ta nite chan?';
openai.chat.completions.create = async () => ({ choices: [{ message: { content: answer } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });

db.setSetting('autoReplyEnabled', true);
db.setSetting('draftMode', false);
db.setSetting('mode', 'always');
db.setSetting('timezone', 'Asia/Dhaka');

const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString().slice(0, 19).replace('T', ' ');
// Noon in Dhaka today or the latest one gone by, so the daytime rule passes.
const noon = new Date();
noon.setUTCHours(6, 0, 0, 0);
function chat(id, asked, { hours = 22, status = 'replied' } = {}) {
  db.upsertContact({ id, name: 'Rina', number: id.split('@')[0] });
  const at = new Date(noon - hours * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  for (const [direction, body, state] of [['in', asked, 'received'], ['out', 'Ji ache', status]]) {
    const row = db.logMessage({ contactId: id, direction, body, status: state });
    db.getDb().prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(at, row.id);
  }
  db.getDb().prepare('UPDATE contacts SET last_message_at = ? WHERE id = ?').run(at, id);
}

await runCases('follow-up', {
  'the agent is off until the owner turns it on': async () => {
    chat('8801700000001@c.us', 'saree er dam koto?');
    assert.equal(await f.runFollowUpAgent(noon), null);
    assert.equal(sent.length, 0);
  },
  'someone who asked about buying and went quiet is reminded once': async () => {
    f.saveFollowUpSettings({ enabled: true });
    chat('8801700000002@c.us', 'kemon achen');
    chat('8801700000003@c.us', 'price?', { status: 'owner' });
    chat('8801700000004@c.us', 'price?', { hours: 3 });
    const done = await f.runFollowUpAgent(noon);
    assert.deepEqual([done.contactId, done.status], ['8801700000001@c.us', 'sent']);
    assert.deepEqual(sent, [['8801700000001@c.us', answer]]);
    assert.equal(await f.runFollowUpAgent(noon), null);
    assert.equal(f.recentFollowUps().length, 1);
  },
  'it stays quiet at night, in approval mode, after an order, and when the AI says SKIP': async () => {
    chat('8801700000005@c.us', 'order korbo');
    assert.equal(await f.runFollowUpAgent(new Date(noon.getTime() + 11 * 3600000)), null);
    db.setSetting('draftMode', true);
    assert.equal(await f.runFollowUpAgent(noon), null);
    db.setSetting('draftMode', false);
    db.getDb().prepare("INSERT INTO orders (contact_id, items, fields, created_at) VALUES (?, '[]', '{}', ?)").run('8801700000005@c.us', ago(1));
    assert.equal(await f.runFollowUpAgent(noon), null);
    chat('8801700000006@c.us', 'delivery charge koto');
    answer = 'SKIP';
    assert.equal((await f.runFollowUpAgent(noon)).status, 'skipped');
    assert.equal(sent.length, 1);
  },
  'a scheduled message waits for its time and goes out once, with the name': async () => {
    const id = '8801700000001@c.us';
    assert.throws(() => f.scheduleMessage({ contactId: id, text: 'x', dueAt: ago(1) }), /future/);
    const due = new Date(Date.now() + 3600000);
    f.scheduleMessage({ contactId: id, text: 'Hi {name}, ready', dueAt: due.toISOString() });
    assert.equal(await f.sendDueCustomerMessages(new Date()), null);
    online = false;
    const later = new Date(due.getTime() + 1000);
    assert.equal(await f.sendDueCustomerMessages(later), null);
    assert.equal(f.listScheduled()[0].status, 'pending');
    online = true;
    assert.equal((await f.sendDueCustomerMessages(later)).status, 'sent');
    assert.equal(await f.sendDueCustomerMessages(later), null);
    assert.deepEqual(sent.at(-1), [id, 'Hi Rina, ready']);
  },
  'STOP means no scheduled message, and templates are checked': async () => {
    const id = '8801700000002@c.us';
    const due = new Date(Date.now() + 3600000).toISOString();
    f.scheduleMessage({ contactId: id, text: 'offer', dueAt: due });
    db.getDb().prepare("UPDATE contacts SET opted_out_at = datetime('now') WHERE id = ?").run(id);
    const before = sent.length;
    await f.sendDueCustomerMessages(new Date(Date.now() + 7200000));
    assert.equal(sent.length, before);
    assert.throws(() => f.scheduleMessage({ contactId: id, text: 'offer', dueAt: due }), /does not want/);
    assert.deepEqual(f.saveTemplates([{ name: ' Ready ', text: 'Hi' }]), [{ name: 'Ready', text: 'Hi' }]);
    assert.throws(() => f.saveTemplates([{ name: '', text: 'Hi' }]), /name and a message/);
  }
});
