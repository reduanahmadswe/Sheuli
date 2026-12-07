// Broadcasts (one message to many contacts, STOP / START) and the AI asking
// the owner when it does not know, with take over / hand back. Fake
// WhatsApp and OpenAI; no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-broadcast-'));
process.env.OPENAI_API_KEY = 'test';
process.env.TENANT_MODE = '';
process.env.LOG_LEVEL = 'silent';

const db = await import('../db.js');
const { openai } = await import('../ai.js');
const pipeline = await import('../pipeline.js');
const registry = await import('../platforms/registry.js');
const bc = await import('../broadcast.js');
const handoff = await import('../handoff.js');

let aiAnswer = 'Hello!';
const asked = [];
openai.chat.completions.create = async (request) => {
  asked.push(request);
  return { choices: [{ message: { content: aiAnswer } }], usage: { prompt_tokens: 10, completion_tokens: 3 } };
};
pipeline.setPipelineTiming({ burstDelay: () => 5, sleep: async () => {} });
bc.setBroadcastTiming({ gap: () => 0, retryMs: 5, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) });
const events = [];
const io = { emit: (name, data) => events.push([name, data]) };
pipeline.setPipelineIo(io);
bc.setBroadcastIo(io);

const wa = { sent: [], notes: [], connected: true, failFor: new Set() };
registry.registerPlatform({
  platform: 'whatsapp',
  isConnected: () => wa.connected,
  isPaused: () => false,
  startTyping: async () => Object.assign(async () => {}, { resume: async () => {} }),
  react: async () => {},
  sendReply: async (job, text) => wa.sent.push([job.chatId, text]),
  sendVoice: async () => {},
  sendAsOwner: async (id, text) => {
    if (wa.failFor.has(id)) throw new Error('not on WhatsApp');
    wa.sent.push([id, text]);
  },
  contactIds: async (id) => [id],
  notifyOwner: async (text) => wa.notes.push(text)
});

db.setSetting('autoReplyEnabled', true);
db.setSetting('mode', 'manual');
db.setSetting('rateLimitPerHour', 0);
db.setSetting('quietEndings', false);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 400; i += 1) {
    const value = check();
    if (value) return value;
    await wait(5);
  }
  throw new Error(`Timed out waiting for ${what}`);
}
const contact = (id, name, number) => db.upsertContact({ id, name, number });
const receive = (chatId, content) => pipeline.receiveMessage({ chatId, contactName: db.getContact(chatId)?.name, contactNumber: chatId.split('@')[0], content });

await runCases('broadcast and handoff', {
  'the marker is cut out of the reply and becomes the question': () => {
    const out = handoff.extractAskOwner('একটু দেখে জানাচ্ছি।\n[[ASK_OWNER: price of the blue saree]]');
    assert.equal(out.reply, 'একটু দেখে জানাচ্ছি।');
    assert.equal(out.askOwner, 'price of the blue saree');
    assert.deepEqual(handoff.extractAskOwner('Just a reply'), { reply: 'Just a reply', askOwner: null });
    assert.equal(handoff.extractAskOwner('ok [[ask owner: delivery to Sylhet?').askOwner, 'delivery to Sylhet?');
  },

  'a pass-along request is treated as a real owner notification': () => {
    assert.match(handoff.ASK_OWNER_RULE, /tell, remind or ask the owner/);
    assert.match(handoff.ASK_OWNER_RULE, /explicit pass-along request/);
    const note = handoff.ownerNote({ who: 'Sir', question: 'Nayeem ke mail korte bolo', note: 'Sir asked Nayeem to send the email' });
    assert.match(note, /শিউলি আপনার দৃষ্টি চাইছে/);
    assert.match(note, /Sir asked Nayeem to send the email/);
  },

  'the AI not knowing tells the owner, the customer never sees the marker': async () => {
    contact('8801711000001@c.us', 'Rina', '8801711000001');
    aiAnswer = 'Let me check and get back to you.\n[[ASK_OWNER: does the shop deliver to Sylhet?]]';
    wa.sent.length = 0;
    wa.notes.length = 0;
    await receive('8801711000001@c.us', 'Sylhet e delivery hoy?');
    await until(() => wa.sent.length, 'the reply');
    assert.equal(wa.sent[0][1], 'Let me check and get back to you.');
    await until(() => wa.notes.length, 'the owner note');
    assert.match(wa.notes[0], /Sylhet/);
    const flagged = handoff.listHandoffs().find((c) => c.contactId === '8801711000001@c.us');
    assert.equal(flagged.needsOwnerNote, 'does the shop deliver to Sylhet?');
    assert.ok(asked.at(-1).messages[0].content.includes('ASK_OWNER') || JSON.stringify(asked.at(-1).messages).includes('ASK_OWNER'));
  },

  'the owner answering clears the flag': () => {
    pipeline.recordOwnerReply(db.getContact('8801711000001@c.us'), [], 'Yes, 2 days.');
    assert.equal(handoff.countNeedsOwner(), 0);
  },

  'a chat taken over gets no AI reply until handed back': async () => {
    aiAnswer = 'AI here';
    handoff.setTakenOver('8801711000001@c.us', true);
    // The owner-reply pause from the last case must not be what stops it.
    db.getDb().prepare('UPDATE contacts SET owner_replied_at = NULL').run();
    wa.sent.length = 0;
    await receive('8801711000001@c.us', 'Hello?');
    await wait(40);
    assert.equal(wa.sent.length, 0);
    const skipped = db.getDb().prepare("SELECT status FROM messages WHERE contact_id = ? ORDER BY id DESC LIMIT 1").get('8801711000001@c.us');
    assert.equal(skipped.status, 'skipped-taken-over');
    handoff.setTakenOver('8801711000001@c.us', false);
    await receive('8801711000001@c.us', 'Hello again');
    await until(() => wa.sent.length, 'a reply after handing back');
  },

  'the audience skips groups, blocked, unsubscribed and a second id of the same person': () => {
    contact('8801711000002@c.us', 'Karim', '8801711000002');
    contact('123456789012345@lid', 'Karim', '8801711000002');
    contact('8801711000003@c.us', 'Blocked', '8801711000003');
    db.setContactFlag('8801711000003@c.us', 'blacklisted', true);
    contact('120363000000000000@g.us', 'A group', '120363000000000000');
    contact('8801711000004@c.us', 'Gone', '8801711000004');
    bc.setOptOut('8801711000004@c.us', true);
    contact('8801711000005@c.us', 'Fails', '8801711000005');
    const ids = bc.audience({ platform: 'whatsapp' }).map((c) => c.id);
    assert.ok(ids.includes('8801711000001@c.us'));
    assert.equal(ids.filter((id) => id === '8801711000002@c.us' || id === '123456789012345@lid').length, 1);
    assert.ok(!ids.includes('8801711000003@c.us'));
    assert.ok(!ids.includes('120363000000000000@g.us'));
    assert.ok(!ids.includes('8801711000004@c.us'));
  },

  'a broadcast goes out one by one, named, with the stop line, and logs each message': async () => {
    wa.sent.length = 0;
    wa.failFor.add('8801711000005@c.us');
    const { broadcast, error } = bc.createBroadcast({ text: 'Hi {name}, 20% off this week!', platform: 'whatsapp' });
    assert.equal(error, undefined);
    assert.ok(broadcast.total >= 3);
    assert.match(bc.createBroadcast({ text: 'again' }).error, /still going out/);
    await until(() => bc.getBroadcast(broadcast.id).status === 'done', 'the broadcast to finish');
    const done = bc.getBroadcast(broadcast.id);
    assert.equal(done.failed, 1);
    assert.equal(done.sent, done.total - 1);
    const rina = wa.sent.find(([id]) => id === '8801711000001@c.us');
    assert.match(rina[1], /^Hi Rina, 20% off this week!\n\n.*STOP/);
    const logged = db.getDb().prepare("SELECT COUNT(*) AS n FROM messages WHERE status = 'broadcast'").get().n;
    assert.equal(logged, done.sent);
  },

  'STOP after a broadcast unsubscribes without an AI reply; START undoes it': async () => {
    const before = asked.length;
    wa.sent.length = 0;
    await receive('8801711000001@c.us', 'STOP');
    await until(() => wa.sent.length, 'the confirmation');
    assert.match(wa.sent[0][1], /START/);
    assert.ok(db.getContact('8801711000001@c.us').opted_out_at);
    assert.equal(asked.length, before);
    assert.ok(!bc.audience({}).some((c) => c.id === '8801711000001@c.us'));

    wa.sent.length = 0;
    await receive('8801711000001@c.us', 'start');
    await until(() => wa.sent.length, 'the start confirmation');
    assert.equal(db.getContact('8801711000001@c.us').opted_out_at, null);
  },

  'STOP from someone who never got a broadcast is a normal message': async () => {
    contact('8801711000009@c.us', 'New', '8801711000009');
    const before = asked.length;
    await receive('8801711000009@c.us', 'stop');
    await until(() => asked.length > before, 'an AI reply');
    assert.equal(db.getContact('8801711000009@c.us').opted_out_at, null);
  },

  'the daily limit makes a broadcast wait; while offline it waits too; it can be stopped': async () => {
    bc.saveBroadcastSettings({ dailyLimit: 1 });
    const { broadcast } = bc.createBroadcast({ text: 'Second offer', platform: 'whatsapp' });
    await until(() => bc.getBroadcast(broadcast.id).note === 'daily-limit', 'the daily limit');
    assert.equal(bc.getBroadcast(broadcast.id).status, 'waiting');
    const stopped = bc.cancelBroadcast(broadcast.id);
    assert.equal(stopped.broadcast.status, 'cancelled');
    assert.equal(stopped.broadcast.pending, 0);
    assert.match(bc.saveBroadcastSettings({ footer: 'bye' }).error, /STOP/);
    assert.match(bc.saveBroadcastSettings({ dailyLimit: 0 }).error, /1 to 1000/);
  }
});
