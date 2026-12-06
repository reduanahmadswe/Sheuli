// The user's own Telegram bot, running inside their bot process beside
// WhatsApp. Messages are fetched by long polling. Nothing here may throw into
// the process: an unhandled error would take WhatsApp down with it, so every
// asynchronous path ends in a catch.
import crypto from 'node:crypto';
import { replyVoice } from '../account.js';
import logger from '../logger.js';
import { encryptSecret, decryptSecret } from '../secrets.js';
import { createTelegramApi, TelegramError, TOKEN_RE, API_BASE } from './api.js';
import { describeTelegramMessage, parseCommand, senderName, telegramReaction } from './updates.js';
import { telegramContactId, telegramChatId } from '../platforms/ids.js';
import { registerPlatform } from '../platforms/registry.js';
import { receiveMessage, logSkip, emitMessage, dropPending, setPipelineIo } from '../pipeline.js';
import { runOwnerCommand, isOwnerCommand } from '../ownerCommands.js';
import { runOwnerAssistant } from '../ownerAssistant.js';
import { createThrottle } from '../conversation.js';
import { notify } from '../push.js';
import {
  getTelegramAccount,
  updateTelegramAccount,
  saveTelegramAccount,
  deleteTelegramAccount,
  getAllSettings,
  getContact,
  upsertContact,
  touchContact,
  logMessage,
  setIntroSent,
  hasProcessedMessage,
  markMessageProcessed
} from '../db.js';

const LINK_MINUTES = 10;
// Older messages were sent while the bot was off; answering them now would be odd.
const STALE_SECONDS = 120;

const options = {
  fetchImpl: (...args) => fetch(...args),
  base: process.env.TELEGRAM_API_BASE || API_BASE,
  pollSeconds: 25,
  retryMs: 1000
};

// For tests: a fake Telegram, short waits.
export function setTelegramOptions(overrides) {
  Object.assign(options, overrides);
}

const apiFor = (token) => createTelegramApi(token, { fetchImpl: options.fetchImpl, base: options.base });

export class TelegramServiceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

let io = null;
let run = null; // the polling loop: { api, botId, controller, active, error, done }
const chains = new Map(); // chat id -> the promise handling its latest message
const welcomeAllowed = createThrottle(60000);

export function setTelegramIo(socketIo) {
  io = socketIo;
  if (socketIo) setPipelineIo(socketIo);
}

function publicError(err) {
  if (!(err instanceof TelegramError)) return 'Telegram stopped unexpectedly.';
  if (err.code === 401 || err.code === 404) return 'Telegram did not accept this token.';
  if (err.code === 409) return 'This bot is already being used somewhere else.';
  if (!err.code) return 'Could not reach Telegram.';
  return err.message;
}

export function telegramStatus() {
  const account = getTelegramAccount();
  const settings = getAllSettings();
  const optionValues = {
    welcomeEnabled: settings.telegramWelcomeEnabled !== false,
    welcome: settings.telegramWelcome,
    defaultWelcome: defaultWelcome(settings),
    whitelistOnly: settings.telegramWhitelistOnly === true
  };
  if (!account) return { connected: false, state: 'not_connected', options: optionValues };
  let state = 'stopped';
  if (account.enabled) state = run?.active && !run.error ? 'running' : 'error';
  const linking = account.link_code && account.link_expires > Date.now();
  // The token is deliberately not part of this, not even masked.
  return {
    connected: true,
    state,
    bot: { id: account.bot_id, username: account.username, name: account.name },
    connectedAt: account.connected_at,
    error: account.enabled ? account.last_error : null,
    owner: account.owner_chat_id ? { name: account.owner_name } : null,
    linkPending: Boolean(linking),
    options: optionValues
  };
}

const changed = () => io?.emit('telegram:status', telegramStatus());

// ── Texts ───────────────────────────────────────────────────────────────

function defaultWelcome(settings) {
  const voice = replyVoice(settings);
  if (voice.isBusiness) {
    return settings.uiLanguage === 'bn'
      ? `আসসালামু আলাইকুম! ${voice.owner}-এ মেসেজ করার জন্য ধন্যবাদ। কোন পণ্য বা সার্ভিস খুঁজছেন, নাকি অর্ডার করতে চান?`
      : `Hello! Thank you for contacting ${voice.owner}. Which product or service are you looking for, or would you like to order?`;
  }
  const names = { assistant: settings.assistantName, owner: settings.effectiveOwnerName };
  return settings.uiLanguage === 'bn'
    ? `আসসালামু আলাইকুম! আমি ${names.assistant}, ${names.owner}-এর সহকারী। আপনার মেসেজটা এখানে লিখুন।`
    : `Hello! I'm ${names.assistant}, ${names.owner}'s assistant. Write your message here.`;
}

const welcomeText = (settings) => String(settings.telegramWelcome || '').trim() || defaultWelcome(settings);

function contactHelp(settings) {
  const voice = replyVoice(settings);
  if (voice.isBusiness) {
    return settings.uiLanguage === 'bn'
      ? `${voice.owner}-এ স্বাগতম। আপনার প্রশ্ন বা অর্ডার টেক্সট, ভয়েস বা ছবিতে পাঠান।`
      : `Welcome to ${voice.owner}. Send your question or order as text, a voice message or a photo.`;
  }
  return settings.uiLanguage === 'bn'
    ? `আমি ${settings.assistantName}, ${settings.effectiveOwnerName}-এর সহকারী। টেক্সট, ভয়েস বা ছবি পাঠান।`
    : `I'm ${settings.assistantName}, ${settings.effectiveOwnerName}'s assistant. Send a text, voice message or photo.`;
}

function ownerHelp(settings) {
  return [
    `This is your owner chat for ${settings.assistantName}.`,
    '/on, /off — auto-reply',
    '/ — list of modes, /lunch 30m — pick one',
    '/calendar, /availability, /busy 1h, /free',
    '/schedule dentist tomorrow 5pm',
    '/remind kal 5 tay Rafi ke call',
    '/summary — what happened since the last one',
    '/chat off — stop answering plain words here (/chat on to start)',
    'Or just write in plain words: “how many orders today?”'
  ].join('\n');
}

const CONTACT_COMMANDS = [
  { command: 'start', description: 'Start' },
  { command: 'help', description: 'Help' }
];
const OWNER_COMMANDS = [
  { command: 'on', description: 'Auto-reply on' },
  { command: 'off', description: 'Auto-reply off' },
  { command: 'calendar', description: 'Coming events' },
  { command: 'availability', description: 'Am I free?' },
  { command: 'busy', description: 'Mark me busy' },
  { command: 'free', description: 'Mark me free' },
  { command: 'remind', description: 'Set a reminder' },
  { command: 'summary', description: 'Summary of messages' },
  { command: 'help', description: 'All commands' }
];

// The command menu is a convenience: failing to set it changes nothing.
async function setMenu(api, commands, chatId) {
  try {
    await api.setMyCommands(commands, chatId ? { type: 'chat', chat_id: Number(chatId) } : undefined);
  } catch (err) {
    logger.debug({ err: err.message }, 'Could not set the Telegram command menu');
  }
}

// ── Incoming messages ───────────────────────────────────────────────────

async function handleMessage(current, message) {
  const chat = message.chat;
  if (!chat || message.from?.is_bot) return;
  const described = describeTelegramMessage(message);
  if (!described) return;

  const chatId = telegramContactId(chat.id);
  const messageId = `${chatId}:${current.botId}:${message.message_id}`;
  if (hasProcessedMessage(messageId)) return;
  markMessageProcessed(messageId);

  // Only one-to-one chats are ever answered.
  if (chat.type !== 'private') {
    logSkip(chatId, chat.type === 'channel' ? 'skipped-channel' : 'skipped-group', chat.title || chatId);
    return;
  }
  if (message.date && Date.now() / 1000 - message.date > STALE_SECONDS) {
    logSkip(chatId, 'skipped-offline-history', senderName(message.from) || chatId);
    return;
  }

  const account = getTelegramAccount();
  if (!account || account.bot_id !== current.botId) return;
  const command = described.kind ? null : parseCommand(described.content, account.username);
  if (command?.other) return;

  if (command?.name === 'start' && isLinkCode(account, command.args)) {
    await linkOwner(current, message);
    return;
  }
  if (account.owner_chat_id === String(chat.id)) {
    await handleOwnerChat(current, chat.id, described, command);
    return;
  }

  const contactName = senderName(message.from);
  const contactNumber = message.from?.username ? `@${message.from.username}` : null;
  if (command) {
    await handleContactCommand(current, { chatId, contactName, contactNumber, text: described.content, command });
    return;
  }

  const { file } = described;
  await receiveMessage({
    chatId,
    contactName,
    contactNumber,
    content: described.content,
    kind: described.kind,
    caption: described.caption,
    durationSec: described.durationSec,
    loadMedia: async () => {
      if (!file) return null;
      const data = await current.api.downloadFile(file.id, file.maxBytes);
      return data ? { data, mimetype: file.mimetype } : null;
    },
    extra: { telegramMessageId: message.message_id }
  });
}

// /start gets the welcome message, any other command a short explanation. Both
// are fixed texts: no AI call, no credit.
async function handleContactCommand(current, { chatId, contactName, contactNumber, text, command }) {
  upsertContact({ id: chatId, name: contactName, number: contactNumber });
  touchContact(chatId);
  logMessage({ contactId: chatId, contactName, direction: 'in', body: text, status: 'received' });
  emitMessage({ contactId: chatId, contactName, direction: 'in', body: text, status: 'received' });

  const contact = getContact(chatId);
  const refusal = contact.blacklisted ? 'blacklisted' : adapter.refuses(contact);
  if (refusal) {
    logSkip(chatId, refusal, contactName);
    return;
  }
  const settings = getAllSettings();
  if (settings.telegramWelcomeEnabled === false || !welcomeAllowed(chatId)) {
    logSkip(chatId, 'skipped', contactName);
    return;
  }
  const isStart = command.name === 'start';
  const answer = isStart ? welcomeText(settings) : contactHelp(settings);
  await current.api.sendMessage(telegramChatId(chatId), answer);
  if (isStart) setIntroSent(chatId, true);
  logMessage({ contactId: chatId, contactName, direction: 'out', body: answer, status: 'welcome' });
  emitMessage({ contactId: chatId, contactName, direction: 'out', body: answer, status: 'welcome' });
}

// ── The owner's own chat ────────────────────────────────────────────────

function isLinkCode(account, given) {
  if (!account.link_code || account.link_expires < Date.now()) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(account.link_code);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function linkOwner(current, message) {
  const previous = getTelegramAccount().owner_chat_id;
  updateTelegramAccount({
    owner_chat_id: String(message.chat.id),
    owner_name: senderName(message.from) || '',
    link_code: null,
    link_expires: 0
  });
  dropPending('telegram');
  changed();
  if (previous && previous !== String(message.chat.id)) await setMenu(current.api, CONTACT_COMMANDS, previous);
  await setMenu(current.api, OWNER_COMMANDS, message.chat.id);
  await current.api.sendMessage(message.chat.id, `Linked. ${ownerHelp(getAllSettings())}`);
}

async function handleOwnerChat(current, chatId, described, command) {
  const reply = (text) => current.api.sendMessage(chatId, text);
  const settings = getAllSettings();
  if (command && ['start', 'help'].includes(command.name)) {
    await reply(ownerHelp(settings));
    return;
  }
  const text = command ? command.text : described.content;
  if (!described.kind && isOwnerCommand(text) && (await runOwnerCommand(text, { reply, io, platform: 'telegram' }))) return;
  // Plain words go to the assistant (the dashboard setting can turn that off).
  if (!described.kind && text && (await runOwnerAssistant(text, { reply, io, platform: 'telegram' }))) return;
  await reply('This is your owner chat. Send /help for the commands.');
}

// ── Polling ─────────────────────────────────────────────────────────────

// Messages of one chat are handled in order; different chats do not wait for
// each other (reading a voice note takes seconds).
function dispatch(current, update) {
  const message = update.message;
  if (!message?.chat) return;
  const key = String(message.chat.id);
  const next = (chains.get(key) || Promise.resolve())
    .then(() => (current.active ? handleMessage(current, message) : undefined))
    .catch((err) => logger.error({ err: err?.message || String(err) }, 'Could not handle a Telegram message'))
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  chains.set(key, next);
}

// Resolves when every message received so far has been handled (for tests).
export const telegramSettled = () => Promise.allSettled([...chains.values()]);

function pause(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

function recordError(current, message) {
  if (current.error === message) return;
  current.error = message;
  updateTelegramAccount({ last_error: message });
  changed();
}

async function poll(current) {
  let failures = 0;
  while (current.active) {
    try {
      const account = getTelegramAccount();
      if (!account || account.bot_id !== current.botId) break;
      const updates = await current.api.getUpdates({
        offset: account.update_offset,
        timeout: options.pollSeconds,
        signal: current.controller.signal
      });
      if (!current.active) break;
      failures = 0;
      if (current.error) {
        current.error = null;
        updateTelegramAccount({ last_error: null });
        changed();
      }
      if (!updates.length) continue;
      for (const update of updates) dispatch(current, update);
      updateTelegramAccount({ update_offset: updates.at(-1).update_id + 1 });
    } catch (err) {
      if (!current.active) break;
      failures += 1;
      const fatal = err instanceof TelegramError && (err.code === 401 || err.code === 404);
      logger.warn({ err: err?.message || String(err), code: err?.code, failures }, 'Telegram polling failed');
      recordError(current, publicError(err));
      if (fatal) {
        // The token was revoked: trying again cannot help.
        current.active = false;
        dropPending('telegram');
        notify('telegram').catch(() => {});
        changed();
        break;
      }
      if (err.code === 409) await current.api.deleteWebhook().catch(() => {});
      const backoff = Math.min(60, 2 ** Math.min(failures - 1, 6)) * options.retryMs;
      await pause(Math.max(backoff, (err.retryAfter || 0) * 1000), current.controller.signal);
    }
  }
}

function startPolling(token, botId) {
  const current = { api: apiFor(token), botId, controller: new AbortController(), active: true, error: null, done: null };
  run = current;
  current.done = poll(current).catch((err) => {
    current.active = false;
    logger.error({ err: err?.message || String(err) }, 'Telegram polling stopped');
  });
}

async function stopPolling() {
  const current = run;
  if (!current) return;
  run = null;
  current.active = false;
  current.controller.abort();
  dropPending('telegram');
  await current.done;
}

// ── Connecting ──────────────────────────────────────────────────────────

// Connect, start, stop and disconnect never overlap.
let queue = Promise.resolve();
function serial(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

function storedToken(account) {
  const token = decryptSecret(account.token);
  if (!token) throw new TelegramServiceError('The saved token can no longer be read. Please connect the bot again.', 409);
  return token;
}

const requireAccount = () => {
  const account = getTelegramAccount();
  if (!account) throw new TelegramServiceError('No Telegram bot is connected.', 409);
  return account;
};

async function identify(token) {
  try {
    const me = await apiFor(token).getMe();
    return { id: String(me.id), username: me.username || '', name: me.first_name || me.username || 'Bot' };
  } catch (err) {
    throw new TelegramServiceError(publicError(err), err.code === 401 || err.code === 404 ? 400 : 502);
  }
}

function checkFormat(token) {
  const value = String(token || '').trim();
  if (!TOKEN_RE.test(value)) throw new TelegramServiceError('That does not look like a BotFather token.');
  return value;
}

// Checks a token (a new one, or the saved one) without changing anything.
export async function verifyTelegram(token) {
  const value = token ? checkFormat(token) : storedToken(requireAccount());
  return { ok: true, bot: await identify(value) };
}

async function begin(token) {
  const api = apiFor(token);
  try {
    await api.deleteWebhook();
  } catch (err) {
    throw new TelegramServiceError(publicError(err), 502);
  }
  await stopPolling();
  const account = getTelegramAccount();
  updateTelegramAccount({ enabled: 1, last_error: null });
  startPolling(token, account.bot_id);
  await setMenu(api, CONTACT_COMMANDS);
  if (account.owner_chat_id) await setMenu(api, OWNER_COMMANDS, account.owner_chat_id);
}

export const connectTelegram = (token) =>
  serial(async () => {
    const value = checkFormat(token);
    const bot = await identify(value);
    await stopPolling();
    saveTelegramAccount({ botId: bot.id, username: bot.username, name: bot.name, token: encryptSecret(value) });
    await begin(value);
    changed();
    return telegramStatus();
  });

export const startTelegramBot = () =>
  serial(async () => {
    const token = storedToken(requireAccount());
    const bot = await identify(token);
    updateTelegramAccount({ username: bot.username, name: bot.name });
    await begin(token);
    changed();
    return telegramStatus();
  });

export const stopTelegramBot = () =>
  serial(async () => {
    requireAccount();
    await stopPolling();
    updateTelegramAccount({ enabled: 0, last_error: null });
    changed();
    return telegramStatus();
  });

export const disconnectTelegram = () =>
  serial(async () => {
    await stopPolling();
    deleteTelegramAccount();
    changed();
    return telegramStatus();
  });

// A one-time link: whoever presses Start on it becomes the owner chat.
export function createOwnerLink() {
  const account = requireAccount();
  if (!run?.active) throw new TelegramServiceError('Start the Telegram bot first.', 409);
  const code = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + LINK_MINUTES * 60000;
  updateTelegramAccount({ link_code: code, link_expires: expiresAt });
  return { url: `https://t.me/${account.username}?start=${code}`, command: `/start ${code}`, expiresAt };
}

export async function unlinkOwner() {
  const account = requireAccount();
  updateTelegramAccount({ owner_chat_id: null, owner_name: '', link_code: null, link_expires: 0 });
  if (run?.active && account.owner_chat_id) await setMenu(run.api, CONTACT_COMMANDS, account.owner_chat_id);
  changed();
  return telegramStatus();
}

// Called when the bot process starts. Never throws: Telegram problems stay
// Telegram's.
export function startTelegram(socketIo) {
  try {
    setTelegramIo(socketIo);
    const account = getTelegramAccount();
    if (!account?.enabled || run?.active) return;
    const token = decryptSecret(account.token);
    if (!token) {
      updateTelegramAccount({ last_error: 'The saved token can no longer be read. Please connect the bot again.' });
      return;
    }
    startPolling(token, account.bot_id);
    logger.info({ bot: account.username }, 'Telegram bot started');
  } catch (err) {
    logger.error({ err: err?.message || String(err) }, 'Could not start the Telegram bot');
  }
}

// Called on shutdown; the bot starts again with the process.
export async function shutdownTelegram() {
  try {
    await stopPolling();
  } catch (err) {
    logger.warn({ err: err?.message || String(err) }, 'Error stopping the Telegram bot');
  }
}

// ── Telegram's side of the shared reply pipeline ────────────────────────

function liveApi() {
  if (!run?.active) throw new Error('The Telegram bot is not running');
  return run.api;
}

const send = (contactId, text) => liveApi().sendMessage(telegramChatId(contactId), text);

const adapter = {
  platform: 'telegram',
  isConnected: () => Boolean(run?.active),
  isPaused: () => !run?.active,
  // A bot can be messaged by anyone who finds it, so the owner may limit
  // replies (and spending) to contacts they have allowed.
  refuses: (contact) => (getAllSettings().telegramWhitelistOnly === true && !contact.whitelisted ? 'skipped-not-whitelisted' : null),
  async startTyping(contactId, state = 'typing') {
    const action = state === 'recording' ? 'record_voice' : 'typing';
    const show = async () => {
      try {
        await liveApi().sendChatAction(telegramChatId(contactId), action);
      } catch (err) {
        logger.debug({ err: err.message }, 'Could not send typing state');
      }
    };
    await show();
    // Telegram drops the indicator after about five seconds.
    const refresh = setInterval(show, 4500);
    refresh.unref?.();
    const stop = async () => clearInterval(refresh);
    stop.resume = show;
    return stop;
  },
  react: ({ chatId, telegramMessageId }, emoji) =>
    liveApi().setMessageReaction(telegramChatId(chatId), telegramMessageId, telegramReaction(emoji)),
  sendReply: ({ chatId }, text) => send(chatId, text),
  sendVoice: ({ chatId }, audio) => liveApi().sendVoice(telegramChatId(chatId), audio),
  sendAsOwner: send,
  sendMedia: ({ chatId }, media) => liveApi().sendMedia(telegramChatId(chatId), media),
  contactIds: async (contactId) => [contactId],
  async notifyOwner(text) {
    const owner = getTelegramAccount()?.owner_chat_id;
    if (!owner) throw new Error('No Telegram owner chat is linked');
    await liveApi().sendMessage(owner, text);
  }
};

registerPlatform(adapter);
