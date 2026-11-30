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
    prompts.push(body.messages);
    replyNumber += 1;
    realSetTimeout(() => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: `reply ${replyNumber}` } }], usage: {} }));
    }, generationDelayMs);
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
const { setSetting, getContact, getLogs, closeDb } = await import('../db.js');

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
fakeOpenAi.close();
closeDb();
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
process.exit(failed ? 1 : 0);
