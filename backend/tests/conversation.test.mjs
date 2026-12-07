// How replies behave in a real chat. The real message handling runs against a
// fake WhatsApp client, a local stand-in for OpenAI and a throwaway database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { register } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import {
  burstDelayMs,
  typingDelayMs,
  isOwnerActive,
  createBurstBuffer,
  createSendTracker,
  createThrottle
} from '../conversation.js';

// Waits of half a second or more run twenty times faster.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, ms >= 500 ? ms / 20 : ms, ...args);
const pause = (ms) => new Promise((resolve) => realSetTimeout(resolve, ms));

const prompts = [];
const speech = [];
let generationDelayMs = 0;
let replyNumber = 0;
let nextReply = null;
const noteRequests = [];

const fakeOpenAi = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const body = JSON.parse(raw);
    if (req.url.endsWith('/audio/speech')) {
      speech.push(body);
      res.end(Buffer.from('opus-bytes'));
      return;
    }
    const respond = (content) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: {} }));
    };
    // Contact-memory notes ask for JSON; everything else is a chat reply.
    if (body.response_format) {
      noteRequests.push(body.messages);
      respond(JSON.stringify({ facts: ['Has an exam on Sunday'] }));
      return;
    }
    prompts.push(body.messages);
    replyNumber += 1;
    const content = nextReply || `reply ${replyNumber}`;
    nextReply = null;
    realSetTimeout(() => respond(content), generationDelayMs);
  });
});
await new Promise((resolve) => fakeOpenAi.listen(0, '127.0.0.1', resolve));

// Set before importing the app: config.js reads these once.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-helper-chat-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  TENANT_MODE: '',
  DASHBOARD_PASSWORD: 'test-password',
  OPENAI_API_KEY: 'test-key',
  OPENAI_BASE_URL: `http://127.0.0.1:${fakeOpenAi.address().port}/v1`,
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent'
});

register('./helpers/fake-loader.mjs', import.meta.url);
const fake = await import('./helpers/fake-whatsapp-web.mjs');
const { initWhatsApp, destroyClient } = await import('../whatsapp.js');
const { setSetting, getContact, getLogs, listFacts, closeDb } = await import('../db.js');
const { default: express } = await import('express');
const { default: contactsRouter } = await import('../routes/contacts.js');
const { default: settingsRouter } = await import('../routes/settings.js');
const { default: chatsRouter } = await import('../routes/chats.js');
const { default: draftsRouter } = await import('../routes/drafts.js');
const { default: remindersRouter } = await import('../routes/reminders.js');
const { default: testChatRouter } = await import('../routes/testChat.js');
const { default: insightsRouter } = await import('../routes/insights.js');
const { sendDueReminders } = await import('../reminderJob.js');
const { listDrafts, listReminders, addReminder, getDailyCost, getDb } = await import('../db.js');
const { parseNaturalLanguageEvent } = await import('../services/googleCalendar.js');

const app = express();
app.use(express.json());
app.use('/api/contacts', contactsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/chats', chatsRouter);
app.use('/api/drafts', draftsRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/test-chat', testChatRouter);
app.use('/api/insights', insightsRouter);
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

const events = [];
await initWhatsApp({ emit: (name, data) => events.push({ name, data }) });
const whatsapp = fake.client;
whatsapp.emit('ready');
setSetting('autoReplyEnabled', true);

// Long enough for the burst wait, generation and typing to finish.
const settle = () => pause(1600);
const sentTo = (id) => fake.sent.filter((s) => s.to === id);
const statuses = (contactId) => getLogs({ contactId }).map((row) => row.status);
const lastPrompt = () => prompts.at(-1);
const promptText = () => lastPrompt().map((m) => m.content).join('\n');
const reactionsTo = (id) => fake.reactions.filter((r) => r.from === id).map((r) => r.emoji);

// One message from a contact, and time for whatever answers it.
async function exchange(id, body, type) {
  whatsapp.receive(id, body, type);
  await settle();
}

const cases = {
  'the burst wait is 6 to 10 seconds': () => {
    assert.equal(burstDelayMs(() => 0), 6000);
    assert.equal(burstDelayMs(() => 1), 10000);
  },

  'longer replies take longer to type, within limits': () => {
    const typed = (length) => typingDelayMs('x'.repeat(length), 0, () => 0.5);
    assert.equal(typed(1), 2500);
    assert.ok(typed(100) > typed(40));
    assert.equal(typed(1000), 12000);
    assert.equal(typingDelayMs('x'.repeat(1000), 60000, () => 0.5), 800);
  },

  'the owner pause expires and can be turned off': () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    assert.equal(isOwnerActive('2026-01-01 11:45:00', 30, now), true);
    assert.equal(isOwnerActive('2026-01-01 11:00:00', 30, now), false);
    assert.equal(isOwnerActive('2026-01-01 11:59:00', 0, now), false);
    assert.equal(isOwnerActive(null, 30, now), false);
  },

  'a burst never waits longer than the maximum': () => {
    let clock = 0;
    const waits = [];
    const buffer = createBurstBuffer({
      onFlush: () => {},
      delay: () => 8000,
      maxWait: 30000,
      now: () => clock,
      setTimer: (fn, ms) => waits.push(ms),
      clearTimer: () => {}
    });
    for (clock of [0, 10000, 25000, 29000]) buffer.add('a', clock);
    assert.deepEqual(waits, [8000, 8000, 5000, 1000]);
    assert.equal(buffer.cancel('a').length, 4);
  },

  'a send with no returned ID is still recognised as the assistant’s': async () => {
    const tracker = createSendTracker();
    await tracker.track({ body: 'hi' }, async () => undefined);
    assert.equal(await tracker.isOwnSend({ id: { _serialized: 'a' }, body: 'hi' }), true);
    assert.equal(await tracker.isOwnSend({ id: { _serialized: 'b' }, body: 'hi' }), false);
  },

  'the alert throttle allows one per window': () => {
    let clock = 0;
    const allow = createThrottle(1000, () => clock);
    assert.deepEqual([allow('a'), allow('a'), allow('b')], [true, false, true]);
    clock = 1000;
    assert.equal(allow('a'), true);
  },

  'three quick messages get one plain reply': async () => {
    const before = prompts.length;
    for (const text of ['bhai', 'kal ashbi?', 'janash']) {
      whatsapp.receive('burst@c.us', text);
      await pause(40);
    }
    await settle();
    assert.equal(prompts.length - before, 1);
    assert.equal(lastPrompt().at(-1).content, 'bhai\nkal ashbi?\njanash');
    assert.equal(lastPrompt().filter((m) => m.content === 'bhai').length, 0, 'burst repeated in history');
    assert.equal(sentTo('burst@c.us').length, 1);
    assert.equal(sentTo('burst@c.us')[0].options.quotedMessageId, undefined);
  },

  'the assistant’s own reply is not mistaken for the owner': () => {
    assert.ok(!statuses('burst@c.us').includes('owner'));
    assert.ok(!getContact('burst@c.us').owner_replied_at);
  },

  'if the owner answers first, nothing is sent': async () => {
    const before = prompts.length;
    whatsapp.receive('taken@c.us', 'are you free?');
    await pause(100);
    whatsapp.ownerTypes('taken@c.us', 'yes, call me at 5');
    await settle();
    assert.equal(prompts.length, before);
    assert.equal(sentTo('taken@c.us').length, 0);
    assert.ok(statuses('taken@c.us').includes('owner'));
    assert.ok(getContact('taken@c.us').owner_replied_at);
  },

  'later messages in that chat are left to the owner': async () => {
    whatsapp.receive('taken@c.us', 'ok see you');
    await settle();
    assert.equal(sentTo('taken@c.us').length, 0);
    assert.ok(statuses('taken@c.us').includes('skipped-owner-active'));
  },

  'once the pause is off, the owner’s words are given as context': async () => {
    setSetting('ownerPauseMinutes', 0);
    whatsapp.receive('taken@c.us', 'what time again?');
    await settle();
    setSetting('ownerPauseMinutes', 30);
    assert.equal(sentTo('taken@c.us').length, 1);
    const context = lastPrompt().find((m) => m.content.includes('yes, call me at 5'));
    assert.equal(context?.role, 'system');
    assert.match(context.content, /personally sent/);
  },

  'an owner reply during writing stops the assistant’s one': async () => {
    generationDelayMs = 400;
    whatsapp.receive('race@c.us', 'hello?');
    await pause(650);
    whatsapp.ownerTypes('race@c.us', 'hi, here');
    await settle();
    generationDelayMs = 0;
    assert.equal(sentTo('race@c.us').length, 0);
    assert.ok(statuses('race@c.us').includes('skipped-owner-active'));
  },

  'an urgent message reaches the owner’s own chat once': async () => {
    whatsapp.receive('urgent@c.us', 'urgent! call me');
    await pause(100);
    whatsapp.receive('urgent@c.us', 'urgent please');
    await settle();
    const alerts = sentTo('owner@c.us');
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].content, /Rafi: "urgent! call me"/);
    assert.ok(events.some((e) => e.name === 'emergency:alert'));
    assert.ok(!statuses('owner@c.us').includes('owner'), 'the alert was treated as an owner message');
  },

  'a voice reply goes out as a voice note': async () => {
    setSetting('voiceReplyMode', 'voice');
    whatsapp.receive('voice@c.us', 'say something');
    await settle();
    setSetting('voiceReplyMode', 'auto');
    const [note] = sentTo('voice@c.us');
    assert.equal(note.options.sendAudioAsVoice, true);
    assert.equal(note.content.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(speech.at(-1).response_format, 'opus');
    assert.ok(!statuses('voice@c.us').includes('owner'));
  },

  'commands from the owner’s own chat still work': async () => {
    whatsapp.ownerTypes('owner@c.us', '/off');
    await pause(200);
    assert.match(sentTo('owner@c.us').at(-1).content, /is now OFF/);
    const before = prompts.length;
    whatsapp.receive('after-off@c.us', 'hello');
    await settle();
    assert.equal(prompts.length, before);
  },

  '"ok" after an answer gets a reaction, not a reply': async () => {
    setSetting('autoReplyEnabled', true);
    await exchange('close@c.us', 'kal ashbi?');
    const before = prompts.length;
    await exchange('close@c.us', 'ok');
    assert.equal(prompts.length, before);
    assert.equal(sentTo('close@c.us').length, 1);
    assert.deepEqual(reactionsTo('close@c.us'), ['👍']);
    assert.ok(statuses('close@c.us').includes('reacted'));
  },

  'a first message of "ok" is still answered': async () => {
    await exchange('fresh@c.us', 'ok');
    assert.equal(sentTo('fresh@c.us').length, 1);
    assert.deepEqual(reactionsTo('fresh@c.us'), []);
  },

  'a sticker gets a reaction': async () => {
    await exchange('sticker@c.us', '', 'sticker');
    assert.equal(sentTo('sticker@c.us').length, 0);
    assert.deepEqual(reactionsTo('sticker@c.us'), ['👍']);
  },

  'turned off, "thanks" gets a reply again': async () => {
    assert.equal((await call('PUT', '/settings', { quietEndings: false })).status, 200);
    await exchange('close@c.us', 'thanks');
    assert.equal(sentTo('close@c.us').length, 2);
    await call('PUT', '/settings', { quietEndings: true });
  },

  'a long reply arrives as two messages and one log entry': async () => {
    const first = 'Walaikum assalam bhai, Rahim ekhon class e ache ar phone ta silent kore rekheche.';
    const second = 'Class shesh hole apnake nije call dibe, joruri hole amake ekhane likhe rakhte paren.';
    nextReply = `${first} ${second}`;
    whatsapp.receive('long@c.us', 'Rahim kothay?');
    await pause(2600);
    assert.deepEqual(sentTo('long@c.us').map((s) => s.content), [first, second]);
    assert.equal(statuses('long@c.us').filter((s) => s === 'replied').length, 1);
    assert.ok(!statuses('long@c.us').includes('owner'));
  },

  'who the contact is and how the owner writes reach the prompt': async () => {
    await exchange('boss@c.us', 'are you there?');
    const saved = await call('PATCH', '/contacts/boss@c.us', { relationship: 'work', note: 'Say sir.' });
    assert.equal(saved.status, 200);
    await call('PUT', '/settings', { styleSamples: ['  ha bhai,   janacchi ', ''] });
    await exchange('boss@c.us', 'send the file');
    assert.match(promptText(), /from work/);
    assert.match(promptText(), /Say sir\./);
    assert.match(promptText(), /- ha bhai, janacchi/);
    assert.match(promptText(), /It is now \w+day/);

    await exchange('someone-else@c.us', 'hello there');
    assert.doesNotMatch(promptText(), /Say sir|from work/, 'one contact’s details leaked to another');
  },

  'bad contact and style input is refused': async () => {
    assert.equal((await call('PATCH', '/contacts/boss@c.us', { relationship: 'enemy' })).status, 400);
    assert.equal((await call('PATCH', '/contacts/boss@c.us', { note: 5 })).status, 400);
    assert.equal((await call('PUT', '/settings', { styleSamples: 'one' })).status, 400);
    assert.equal((await call('PUT', '/settings', { memoryEnabled: 'yes' })).status, 400);
  },

  'a video is acknowledged without guessing': async () => {
    await exchange('video@c.us', '', 'video');
    assert.match(promptText(), /cannot open/);
  },

  'nothing is remembered while memory is off': async () => {
    for (const text of ['one thing', 'two thing', 'three thing', 'four thing']) {
      whatsapp.receive('memory@c.us', text);
      await pause(40);
    }
    await settle();
    assert.equal(noteRequests.length, 0);
  },

  'with memory on, notes are made and used only for that contact': async () => {
    await call('PUT', '/settings', { memoryEnabled: true });
    await exchange('memory@c.us', 'amar Sunday exam');
    assert.equal(noteRequests.length, 1);
    assert.deepEqual(listFacts('memory@c.us').map((f) => f.fact), ['Has an exam on Sunday']);

    await exchange('memory@c.us', 'ki obostha');
    assert.match(promptText(), /Has an exam on Sunday/);
    assert.equal(noteRequests.length, 1, 'noted again without enough new messages');
    await exchange('stranger@c.us', 'hi, who is this');
    assert.doesNotMatch(promptText(), /exam on Sunday/);
  },

  'the owner can see and delete a note': async () => {
    const profile = await call('GET', '/contacts/memory@c.us/profile');
    const [fact] = profile.body.facts;
    assert.equal(fact.fact, 'Has an exam on Sunday');
    assert.equal((await call('DELETE', `/contacts/boss@c.us/memory/${fact.id}`)).status, 404);
    assert.equal((await call('DELETE', `/contacts/memory@c.us/memory/${fact.id}`)).status, 200);
    assert.deepEqual(listFacts('memory@c.us'), []);
  },

  'in approval mode a draft waits and nothing is sent': async () => {
    await call('PUT', '/settings', { memoryEnabled: false, draftMode: true });
    await exchange('draft@c.us', 'price koto?');
    assert.equal(sentTo('draft@c.us').length, 0);
    const [draft] = (await call('GET', '/drafts')).body;
    assert.equal(draft.contact_id, 'draft@c.us');
    assert.equal(draft.incoming, 'price koto?');
    assert.ok(statuses('draft@c.us').includes('drafted'));

    await exchange('draft@c.us', 'ok');
    assert.deepEqual(reactionsTo('draft@c.us'), [], 'reacted without approval');
  },

  'a newer message replaces the draft': async () => {
    const [old] = listDrafts();
    await exchange('draft@c.us', 'ar delivery kobe?');
    assert.equal(listDrafts().length, 1);
    assert.notEqual(listDrafts()[0].id, old.id);
  },

  'an approved draft is sent once, with the owner’s edits': async () => {
    const [draft] = listDrafts();
    assert.equal((await call('POST', `/drafts/${draft.id}/send`, { text: '   ' })).status, 400);
    assert.equal((await call('POST', `/drafts/${draft.id}/send`, { text: 'edited answer' })).status, 200);
    assert.equal((await call('POST', `/drafts/${draft.id}/send`, {})).status, 404);
    assert.deepEqual(sentTo('draft@c.us').map((s) => s.content), ['edited answer']);
    assert.ok(statuses('draft@c.us').includes('replied'));
    assert.ok(!statuses('draft@c.us').includes('owner'));
  },

  'a draft can be thrown away, and dies when the owner replies': async () => {
    await exchange('draft@c.us', 'aro ekta kotha');
    assert.equal((await call('DELETE', `/drafts/${listDrafts()[0].id}`)).status, 200);
    assert.equal(listDrafts().length, 0);

    await exchange('draft2@c.us', 'hello?');
    assert.equal(listDrafts().length, 1);
    whatsapp.ownerTypes('draft2@c.us', 'I will answer');
    await pause(200);
    assert.equal(listDrafts().length, 0);
    await call('PUT', '/settings', { draftMode: false });
  },

  'writing from the dashboard counts as the owner replying': async () => {
    await exchange('dash@c.us', 'are you there');
    const before = sentTo('dash@c.us').length;
    assert.equal((await call('POST', '/chats/dash@c.us/send', { text: 'yes, here' })).status, 200);
    await pause(200);
    assert.equal(sentTo('dash@c.us').length, before + 1);
    assert.equal(statuses('dash@c.us').filter((s) => s === 'owner').length, 1);
    assert.ok(getContact('dash@c.us').owner_replied_at);
  },

  'the dashboard cannot write to strangers, groups or with nothing': async () => {
    assert.equal((await call('POST', '/chats/nobody@c.us/send', { text: 'hi' })).status, 404);
    assert.equal((await call('POST', '/chats/family@g.us/send', { text: 'hi' })).status, 404);
    assert.equal((await call('POST', '/chats/dash@c.us/send', { text: '' })).status, 400);
    assert.equal((await call('POST', '/chats/dash@c.us/send', { text: 'x'.repeat(2001) })).status, 400);
  },

  'a test chat answers without sending or saving anything': async () => {
    await call('PUT', '/settings', { knowledge: 'Website design starts at 8000 taka.' });
    const sentBefore = fake.sent.length;
    const rowsBefore = getDb().prepare('SELECT COUNT(*) AS c FROM messages').get().c;
    const result = await call('POST', '/test-chat', {
      message: 'website koto?',
      history: Array.from({ length: 12 }, (_, i) => ({ from: i % 2 ? 'assistant' : 'you', text: `history-${i}` }))
    });
    assert.equal(result.status, 200);
    assert.match(result.body.reply, /^reply/);
    assert.match(promptText(), /starts at 8000 taka/);
    assert.match(promptText(), /do not guess prices/);
    const promptContents = lastPrompt().map((m) => m.content);
    assert.ok(!promptContents.includes('history-0'));
    assert.ok(!promptContents.includes('history-1'));
    assert.ok(promptContents.includes('history-2'));
    assert.ok(promptContents.includes('history-11'));
    assert.match(promptText(), /previous 4–5 messages/);
    assert.match(promptText(), /conversation continuity has priority/);
    assert.equal(fake.sent.length, sentBefore);
    assert.equal(getDb().prepare('SELECT COUNT(*) AS c FROM messages').get().c, rowsBefore);
    assert.equal((await call('POST', '/test-chat', { message: 'again' })).status, 429, 'no throttle');
    assert.equal((await call('POST', '/test-chat', { message: '' })).status, 400);
  },

  'a time a contact asks about becomes one reminder': async () => {
    await call('PUT', '/settings', { remindersEnabled: true });
    await exchange('remind@c.us', 'kal 5 tay call dio');
    await exchange('remind@c.us', 'mone rekho, kal 5 tay call dio');
    const [reminder, ...rest] = (await call('GET', '/reminders')).body;
    assert.equal(rest.length, 0);
    assert.equal(reminder.contact_id, 'remind@c.us');
    assert.equal((await call('DELETE', `/reminders/${reminder.id}`)).status, 200);
    await call('PUT', '/settings', { remindersEnabled: false });
    await exchange('remind@c.us', 'porshu 6 tay call dio');
    assert.equal(listReminders().length, 0);
  },

  '/remind sets one, and it reaches the owner when due': async () => {
    whatsapp.ownerTypes('owner@c.us', '/remind 30 minute por pani khao');
    await pause(200);
    assert.match(sentTo('owner@c.us').at(-1).content, /Reminder set for/);
    assert.equal(listReminders().length, 1);

    const before = sentTo('owner@c.us').length;
    await sendDueReminders(new Date());
    assert.equal(sentTo('owner@c.us').length, before, 'sent early');
    await sendDueReminders(new Date(Date.now() + 31 * 60000));
    await sendDueReminders(new Date(Date.now() + 32 * 60000));
    assert.equal(sentTo('owner@c.us').length, before + 1);
    assert.match(sentTo('owner@c.us').at(-1).content, /^\*Reminder\*[\s\S]*pani khao/);

    whatsapp.ownerTypes('owner@c.us', '/remind pani khao');
    await pause(200);
    assert.match(sentTo('owner@c.us').at(-1).content, /^When\?/);
  },

  'a reminder that is a day late is dropped, not sent': async () => {
    addReminder({ contactId: 'self', text: 'old', dueAt: new Date(Date.now() - 25 * 3600000) });
    const before = sentTo('owner@c.us').length;
    await sendDueReminders(new Date());
    assert.equal(sentTo('owner@c.us').length, before);
    assert.equal(listReminders().length, 0);
  },

  '/schedule reads times in the owner’s timezone': () => {
    const event = parseNaturalLanguageEvent('/schedule dentist tomorrow 5pm', new Date('2026-11-30T08:00:00Z'), 'Asia/Dhaka');
    assert.equal(event.startTime, '2026-12-01T11:00:00.000Z');
    assert.equal(event.summary, 'Dentist');
    assert.equal(event.displayTime, '5:00 PM');
    const named = parseNaturalLanguageEvent('Sheuli, schedule team meeting at 8pm', new Date('2026-11-30T08:00:00Z'), 'Asia/Dhaka');
    assert.equal(named.summary, 'Team meeting');
  },

  'insights count messages, replies, people and cost': async () => {
    const { status, body } = await call('GET', '/insights?days=7');
    assert.equal(status, 200);
    assert.equal(body.perDay.length, 7);
    assert.equal(body.perHour.length, 24);
    const today = getDb().prepare("SELECT SUM(direction='in' AND status='received') AS r, SUM(status='replied') AS s FROM messages").get();
    assert.equal(body.totals.received, today.r);
    assert.equal(body.totals.replied, today.s);
    assert.equal(body.perDay.at(-1).received, today.r, 'today is not the last day');
    assert.equal(body.perHour.reduce((sum, h) => sum + h.count, 0), today.r);
    assert.ok(body.topContacts.length > 0 && body.topContacts.length <= 8);
    assert.equal((await call('GET', '/insights?days=9999')).body.days, 30);
    assert.ok(getDailyCost('2000-01-01'));
  },

  'messages to groups are ignored': async () => {
    whatsapp.ownerTypes('family@g.us', 'dinner at 8');
    await pause(200);
    assert.deepEqual(statuses('family@g.us'), []);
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
console.log(`\n${total - failed}/${total} conversation test cases passed.`);

await destroyClient();
api.close();
fakeOpenAi.close();
closeDb();
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
process.exit(failed ? 1 : 0);
