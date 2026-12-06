// Telegram as a second channel, against a fake Bot API and a fake OpenAI: the
// shared reply pipeline, drafts, commands, the owner chat, the dashboard routes
// and the promise that Telegram trouble stays Telegram's. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { runCases } from './helpers/run.mjs';
import { createFakeTelegram } from './helpers/fakeTelegram.mjs';

process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-telegram-'));
process.env.OPENAI_API_KEY = 'test';
process.env.TENANT_MODE = '';
process.env.TOKEN_ENCRYPTION_KEY = 'cd'.repeat(32);
process.env.LOG_LEVEL = 'silent';

const TOKEN = `123456789:${'A'.repeat(35)}`;
const db = await import('../db.js');
const { openai } = await import('../ai.js');
const pipeline = await import('../pipeline.js');
const registry = await import('../platforms/registry.js');
const { platformOf, isPrivateTelegramId } = await import('../platforms/ids.js');
const service = await import('../telegram/service.js');
const { describeTelegramMessage, parseCommand } = await import('../telegram/updates.js');
const { splitText, createTelegramApi } = await import('../telegram/api.js');
const { default: telegramRoutes } = await import('../routes/telegram.js');
const { sendDueReminders } = await import('../reminderJob.js');

const asked = [];
openai.chat.completions.create = async (request) => {
  asked.push(request);
  const vision = Array.isArray(request.messages.at(-1).content);
  return { choices: [{ message: { content: vision ? 'A red bag with a price tag.' : 'AI reply' } }], usage: { prompt_tokens: 10, completion_tokens: 3 } };
};
openai.audio.transcriptions.create = async () => ({ text: 'kal asbo' });
openai.audio.speech.create = async () => new Response(Buffer.from('opus'));

const fake = createFakeTelegram({ token: TOKEN });
service.setTelegramOptions({ fetchImpl: fake.fetch, base: 'https://telegram.test', pollSeconds: 0, retryMs: 5 });
pipeline.setPipelineTiming({ burstDelay: () => 5, sleep: async () => {} });

const events = [];
service.setTelegramIo({ emit: (name, data) => events.push([name, data]) });

// A stand-in WhatsApp, to see that the two channels do not disturb each other.
const whatsapp = { sent: [], notes: [], connected: true };
registry.registerPlatform({
  platform: 'whatsapp',
  isConnected: () => whatsapp.connected,
  isPaused: () => false,
  startTyping: async () => Object.assign(async () => {}, { resume: async () => {} }),
  react: async () => {},
  sendReply: async (job, text) => whatsapp.sent.push([job.chatId, text]),
  sendVoice: async () => {},
  sendAsOwner: async (id, text) => whatsapp.sent.push([id, text]),
  contactIds: async (id) => [id],
  notifyOwner: async (text) => {
    if (!whatsapp.connected) throw new Error('offline');
    whatsapp.notes.push(text);
  }
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what = 'condition') {
  for (let i = 0; i < 400; i += 1) {
    const value = check();
    if (value) return value;
    await wait(5);
  }
  throw new Error(`Timed out waiting for ${what}`);
}
// Everything pushed so far has been received, answered and sent.
async function settle() {
  await until(() => fake.queue.every((u) => u.update_id < db.getTelegramAccount().update_offset), 'updates to be taken');
  await service.telegramSettled();
  await until(() => !pipeline.isBusy(), 'replies to finish');
}

const person = (id, extra = {}) => ({ from: { id, first_name: 'Person', username: `u${id}`, ...extra }, chat: { id, type: 'private' } });
const messagesOf = (id) => db.getContactMessages(`tg:${id}`);
const lastStatus = (id) => messagesOf(id).at(-1)?.status;
const sentTo = (id) => fake.sent().filter((c) => String(c.params.chat_id) === String(id)).map((c) => c.params.text);
const settings = (values) => Object.entries(values).forEach(([k, v]) => db.setSetting(k, v));
const BASE_SETTINGS = {
  autoReplyEnabled: true,
  mode: 'manual',
  draftMode: false,
  voiceReplyMode: 'text',
  quietEndings: true,
  emojiEnabled: true,
  rateLimitPerHour: 0,
  costLimitDaily: 100,
  telegramWhitelistOnly: false,
  telegramWelcomeEnabled: true,
  telegramWelcome: ''
};
settings(BASE_SETTINGS);

const app = express();
app.use(express.json());
app.use('/api/telegram', telegramRoutes);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const call = async (method, url = '', body) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/telegram${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  assert.ok(!text.includes(TOKEN), 'the token must never be sent back');
  return { status: response.status, text, data: JSON.parse(text) };
};

await runCases('telegram', {
  'ids say which channel a contact is on; old WhatsApp ids are unchanged': () => {
    assert.equal(platformOf('tg:42'), 'telegram');
    assert.equal(platformOf('8801700000000@c.us'), 'whatsapp');
    assert.equal(platformOf('999@lid'), 'whatsapp');
    assert.ok(isPrivateTelegramId('tg:42') && !isPrivateTelegramId('tg:-100'));
  },
  'messages are described the way WhatsApp ones are': () => {
    assert.equal(describeTelegramMessage({ text: ' hi ' }).content, 'hi');
    assert.equal(describeTelegramMessage({ voice: { file_id: 'v', duration: 4 } }).kind, 'voice');
    const photo = describeTelegramMessage({ photo: [{ file_id: 's', file_size: 10 }, { file_id: 'l', file_size: 9e6 }], caption: 'dam koto?' });
    assert.equal(photo.content, '[Image] dam koto?');
    assert.equal(photo.file.id, 's');
    assert.equal(describeTelegramMessage({ animation: {}, document: {} }).content, '[Video]');
    assert.equal(describeTelegramMessage({ new_chat_members: [] }), null);
    assert.deepEqual(parseCommand('/lunch@My_Bot 30m', 'my_bot'), { name: 'lunch', args: '30m', text: '/lunch 30m' });
    assert.deepEqual(parseCommand('/start@other_bot', 'my_bot'), { other: true });
    assert.equal(parseCommand('hello /start'), null);
    assert.equal(splitText('a'.repeat(9000)).length, 3);
  },
  'errors never carry the token': async () => {
    const api = createTelegramApi(TOKEN, { fetchImpl: async (url) => { throw new Error(`bad ${url}`); } });
    await assert.rejects(api.getMe(), (err) => !err.message.includes(TOKEN) && !String(err.stack).includes(TOKEN));
    const echo = createTelegramApi(TOKEN, { fetchImpl: async () => new Response(JSON.stringify({ ok: false, description: `no ${TOKEN}` }), { status: 400 }) });
    await assert.rejects(echo.getMe(), (err) => !err.message.includes(TOKEN));
  },
  'a badly formed or rejected token is refused and nothing is saved': async () => {
    assert.equal((await call('POST', '/connect', { token: '../../x' })).status, 400);
    await wait(1600);
    const wrong = await call('POST', '/connect', { token: `999999:${'B'.repeat(35)}` });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.data.error, 'Telegram did not accept this token.');
    assert.equal(db.getTelegramAccount(), null);
    assert.equal((await call('GET')).data.state, 'not_connected');
  },
  'connecting verifies the token, stores it encrypted and starts polling': async () => {
    await wait(1600);
    const { status, data } = await call('POST', '/connect', { token: TOKEN });
    assert.equal(status, 200);
    assert.equal(data.state, 'running');
    assert.equal(data.bot.username, 'sheuli_test_bot');
    const stored = db.getTelegramAccount().token;
    assert.ok(stored.startsWith('enc1:') && !stored.includes(TOKEN));
    assert.ok(!JSON.stringify(db.getAllSettings()).includes(TOKEN));
    await until(() => fake.sent('getUpdates').length, 'polling');
    assert.ok(fake.sent('deleteWebhook').length);
    assert.equal((await call('POST', '/verify')).data.bot.username, 'sheuli_test_bot');
  },
  'a text message gets a calendar-aware AI reply and is logged under tg:': async () => {
    fake.reset();
    asked.length = 0;
    fake.push({ ...person(600), text: 'bhai kothay?' });
    await settle();
    assert.deepEqual(sentTo(600), ['AI reply']);
    assert.ok(fake.sent('sendChatAction').length);
    assert.match(asked[0].messages[0].content, /Telegram messages/);
    assert.equal(lastStatus(600), 'replied');
    const contact = db.getContact('tg:600');
    assert.equal(contact.name, 'Person');
    assert.equal(contact.number, '@u600');
    assert.ok(db.getLogs({ platform: 'telegram' }).every((l) => l.contact_id.startsWith('tg:')));
    assert.equal(db.getLogs({ platform: 'whatsapp' }).length, 0);
  },
  'quick messages get one reply, and a repeated update none': async () => {
    fake.reset();
    const update = fake.push({ ...person(601), text: 'ekta kotha' });
    fake.push({ ...person(601), text: 'shunben?' });
    await settle();
    assert.equal(sentTo(601).length, 1);
    db.updateTelegramAccount({ update_offset: update.update_id });
    await wait(80);
    await settle();
    assert.equal(sentTo(601).length, 1);
    fake.queue.length = 0;
  },
  'voice notes are transcribed and images described': async () => {
    fake.reset();
    fake.files.set('v1', Buffer.from('ogg'));
    fake.files.set('p1', Buffer.from('jpg'));
    fake.push({ ...person(602), voice: { file_id: 'v1', duration: 3, mime_type: 'audio/ogg', file_size: 3 } });
    await settle();
    assert.match(messagesOf(602)[0].body, /Voice Note Transcribed.*kal asbo/);
    fake.push({ ...person(603), photo: [{ file_id: 'p1', file_size: 3 }], caption: 'dam?' });
    await settle();
    assert.equal(messagesOf(603)[0].body, '[Image: A red bag with a price tag.] dam?');
    assert.equal(sentTo(603).length, 1);
  },
  'a voice reply goes out as a Telegram voice message': async () => {
    fake.reset();
    settings({ voiceReplyMode: 'voice' });
    fake.push({ ...person(604), text: 'ki obostha' });
    await settle();
    assert.equal(fake.sent('sendVoice').length, 1);
    assert.equal(sentTo(604).length, 0);
    settings({ voiceReplyMode: 'text' });
  },
  'a closing "thanks" gets a reaction Telegram allows': async () => {
    fake.reset();
    fake.push({ ...person(600), text: 'thank you' });
    await settle();
    assert.deepEqual(fake.sent('setMessageReaction')[0].params.reaction, [{ type: 'emoji', emoji: '❤' }]);
    assert.equal(lastStatus(600), 'reacted');
  },
  'blacklisted contacts and off auto-reply cost nothing': async () => {
    fake.reset();
    asked.length = 0;
    db.setContactFlag('tg:600', 'blacklisted', true);
    fake.push({ ...person(600), text: 'hello?' });
    await settle();
    assert.equal(lastStatus(600), 'blacklisted');
    db.setContactFlag('tg:600', 'blacklisted', false);
    settings({ autoReplyEnabled: false });
    fake.files.set('p2', Buffer.from('jpg'));
    fake.push({ ...person(605), photo: [{ file_id: 'p2', file_size: 3 }] });
    await settle();
    assert.equal(lastStatus(605), 'skipped');
    assert.equal(asked.length, 0);
    assert.equal(fake.sent().length, 0);
    settings({ autoReplyEnabled: true });
  },
  'with the allow list on, only allowed contacts get replies': async () => {
    fake.reset();
    asked.length = 0;
    assert.equal((await call('PUT', '/options', { whitelistOnly: true })).data.options.whitelistOnly, true);
    fake.push({ ...person(606), text: 'price koto' });
    await settle();
    assert.equal(lastStatus(606), 'skipped-not-whitelisted');
    assert.equal(asked.length, 0);
    db.setContactFlag('tg:606', 'whitelisted', true);
    fake.push({ ...person(606), text: 'bolen' });
    await settle();
    assert.equal(sentTo(606).length, 1);
    settings({ telegramWhitelistOnly: false });
  },
  '/start sends the welcome message without an AI call': async () => {
    fake.reset();
    asked.length = 0;
    assert.equal((await call('PUT', '/options', { welcome: 'Welcome to our shop' })).status, 200);
    fake.push({ ...person(607), text: '/start' });
    await settle();
    assert.deepEqual(sentTo(607), ['Welcome to our shop']);
    assert.equal(lastStatus(607), 'welcome');
    assert.equal(db.getContact('tg:607').intro_sent, 1);
    fake.push({ ...person(608), text: '/off' });
    await settle();
    assert.match(sentTo(608)[0], /assistant/);
    assert.equal(db.getAllSettings().autoReplyEnabled, true, 'a stranger cannot run owner commands');
    assert.equal(asked.length, 0);
    assert.equal((await call('PUT', '/options', { welcomeEnabled: 'yes' })).status, 400);
    assert.equal((await call('PUT', '/options', { welcome: 'x'.repeat(1001) })).status, 400);
  },
  'group messages are never answered': async () => {
    fake.reset();
    fake.push({ from: { id: 9, first_name: 'G' }, chat: { id: -100200, type: 'supergroup', title: 'Group' }, text: 'hi all' });
    await settle();
    assert.equal(fake.sent().length, 0);
    assert.equal(db.getContactMessages('tg:-100200').at(-1).status, 'skipped-group');
  },
  'messages sent while the bot was off are not answered late': async () => {
    fake.reset();
    fake.push({ ...person(609), text: 'old', date: Math.floor(Date.now() / 1000) - 3600 });
    await settle();
    assert.equal(fake.sent().length, 0);
    assert.equal(lastStatus(609), 'skipped-offline-history');
  },
  'the one-time link makes a chat the owner chat, once': async () => {
    fake.reset();
    const { data } = await call('POST', '/owner-link');
    assert.match(data.url, /^https:\/\/t\.me\/sheuli_test_bot\?start=[0-9a-f]{32}$/);
    fake.push({ ...person(700, { first_name: 'Owner' }), text: '/start wrongcode' });
    await settle();
    assert.equal(db.getTelegramAccount().owner_chat_id, null);
    fake.push({ ...person(700, { first_name: 'Owner' }), text: data.command });
    await settle();
    assert.equal(db.getTelegramAccount().owner_chat_id, '700');
    assert.equal((await call('GET')).data.owner.name, 'Owner');
    fake.push({ ...person(701), text: data.command });
    await settle();
    assert.equal(db.getTelegramAccount().owner_chat_id, '700', 'a used code does nothing');
  },
  'owner commands work in the owner chat without AI': async () => {
    fake.reset();
    asked.length = 0;
    fake.push({ ...person(700), text: '/off' });
    await settle();
    assert.equal(db.getAllSettings().autoReplyEnabled, false);
    fake.push({ ...person(700), text: '/on@sheuli_test_bot' });
    await settle();
    assert.equal(db.getAllSettings().autoReplyEnabled, true);
    fake.push({ ...person(700), text: '/lunch 30m' });
    await settle();
    assert.equal(db.getAllSettings().activeMode, 'lunch');
    // With the plain-words chat off, only commands are understood here.
    db.setSetting('ownerChatEnabled', false);
    fake.push({ ...person(700), text: '/free' });
    fake.push({ ...person(700), text: 'just talking' });
    await settle();
    assert.match(sentTo(700).at(-1), /owner chat/);
    assert.equal(asked.length, 0);
    assert.equal(db.getAllSettings().activeMode, 'normal');
    // With it on (the default), plain words are answered by the assistant.
    db.setSetting('ownerChatEnabled', true);
    fake.push({ ...person(700), text: 'ajker update ki?' });
    await settle();
    assert.equal(asked.length, 1);
  },
  'a reminder set on Telegram arrives on Telegram': async () => {
    fake.reset();
    whatsapp.notes.length = 0;
    fake.push({ ...person(700), text: '/remind in 5 minutes call Rafi' });
    await settle();
    await sendDueReminders(new Date(Date.now() + 6 * 60000));
    assert.match(sentTo(700).at(-1), /Reminder.*[\s\S]*call Rafi/);
    assert.equal(whatsapp.notes.length, 0);
  },
  'owner notes fall back to the other channel': async () => {
    fake.reset();
    whatsapp.connected = false;
    assert.equal(await registry.sendOwnerNote('note'), 'telegram');
    whatsapp.connected = true;
    assert.equal(await registry.sendOwnerNote('note'), 'whatsapp');
  },
  'draft mode waits for approval, then sends on the right channel': async () => {
    fake.reset();
    whatsapp.sent.length = 0;
    settings({ draftMode: true });
    fake.push({ ...person(610), text: 'order korbo' });
    await settle();
    assert.equal(fake.sent().length, 0);
    const draft = db.listDrafts().find((d) => d.contact_id === 'tg:610');
    assert.equal(draft.reply, 'AI reply');
    assert.deepEqual(await pipeline.sendDraft(draft.id, 'Edited'), { ok: true });
    assert.deepEqual(sentTo(610), ['Edited']);
    assert.equal(whatsapp.sent.length, 0);
    assert.equal((await pipeline.sendDraft(draft.id)).status, 404);
    settings({ draftMode: false });
  },
  'writing from the dashboard sends and pauses the assistant there': async () => {
    fake.reset();
    assert.deepEqual(await pipeline.sendFromDashboard('tg:610', 'It is me'), { ok: true });
    assert.deepEqual(sentTo(610), ['It is me']);
    fake.push({ ...person(610), text: 'ok vai, ar ekta kotha?' });
    await settle();
    assert.equal(lastStatus(610), 'skipped-owner-active');
  },
  'stopping keeps drafts and the token; sending says Telegram is off': async () => {
    db.saveDraft({ contactId: 'tg:610', incoming: 'x', reply: 'y' });
    const { data } = await call('POST', '/stop');
    assert.equal(data.state, 'stopped');
    const draft = db.listDrafts()[0];
    const result = await pipeline.sendDraft(draft.id);
    assert.equal(result.status, 409);
    assert.equal(result.error, 'Telegram is not connected right now.');
    assert.ok(db.getDraft(draft.id));
  },
  'a stopped bot stays stopped after a restart, a started one comes back': async () => {
    fake.reset();
    service.startTelegram(null);
    await wait(40);
    assert.equal(fake.sent('getUpdates').length, 0);
    await wait(1600);
    assert.equal((await call('POST', '/start')).data.state, 'running');
    await service.shutdownTelegram();
    fake.reset();
    service.startTelegram({ emit: (name, data) => events.push([name, data]) });
    await until(() => fake.sent('getUpdates').length, 'polling again');
    assert.equal(db.getTelegramAccount().owner_chat_id, '700');
  },
  'network trouble is retried and WhatsApp keeps working': async () => {
    const crashes = [];
    const crash = (err) => crashes.push(err);
    process.on('unhandledRejection', crash);
    fake.reset();
    whatsapp.sent.length = 0;
    fake.failures.set('getUpdates', 'network');
    await until(() => db.getTelegramAccount().last_error, 'the error to be noted');
    assert.equal((await call('GET')).data.state, 'error');
    await pipeline.receiveMessage({ chatId: '8801711111111@c.us', contactName: 'Wa', contactNumber: '8801711111111', content: 'hello' });
    await until(() => !pipeline.isBusy(), 'the WhatsApp reply');
    assert.equal(whatsapp.sent.length, 1);
    fake.failures.clear();
    await until(() => !db.getTelegramAccount().last_error, 'recovery');
    fake.failures.set('sendMessage', { code: 403, description: 'Forbidden: bot was blocked by the user' });
    fake.push({ ...person(611), text: 'hi there friend' });
    await settle();
    assert.equal(lastStatus(611), 'error');
    fake.push({ ...person(612), text: '/start' });
    await settle();
    process.off('unhandledRejection', crash);
    assert.deepEqual(crashes, []);
  },
  'a revoked token stops polling and says so': async () => {
    fake.reset();
    fake.failures.set('getUpdates', { code: 401, description: 'Unauthorized' });
    await until(() => db.getTelegramAccount().last_error, 'the error');
    await wait(30);
    const count = fake.sent('getUpdates').length;
    await wait(80);
    assert.equal(fake.sent('getUpdates').length, count);
    const { data } = await call('GET');
    assert.equal(data.state, 'error');
    assert.equal(data.error, 'Telegram did not accept this token.');
    assert.equal(registry.platformConnected('telegram'), false);
    assert.equal(registry.platformConnected('whatsapp'), true);
    fake.failures.clear();
  },
  'switching the WhatsApp account keeps Telegram history': () => {
    const telegram = db.getLogs({ platform: 'telegram', limit: 1000 }).length;
    assert.ok(db.getLogs({ platform: 'whatsapp' }).length);
    db.clearChatHistory('whatsapp');
    assert.equal(db.getLogs({ platform: 'whatsapp' }).length, 0);
    assert.equal(db.getLogs({ platform: 'telegram', limit: 1000 }).length, telegram);
    assert.ok(db.getContact('tg:610'));
  },
  'disconnecting forgets the token': async () => {
    const { data } = await call('DELETE');
    assert.equal(data.state, 'not_connected');
    assert.equal(db.getTelegramAccount(), null);
    assert.equal((await call('POST', '/stop')).status, 409);
    assert.ok(events.some(([name]) => name === 'telegram:status'));
    assert.ok(!JSON.stringify(events).includes(TOKEN));
  }
});

await service.shutdownTelegram();
server.close();
db.closeDb();
process.exit(process.exitCode || 0);
