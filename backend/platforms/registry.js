// The messaging channels running in this bot process. Each one registers a
// small adapter; everything else (AI, contacts, drafts, reminders, credit) is
// shared and reaches a channel only through it (see ../pipeline.js).
//
// adapter = {
//   platform,                     'whatsapp' | 'telegram'
//   isConnected(),                can the owner send from the dashboard now?
//   isPaused(),                   true while queued replies must be dropped
//   refuses(contact),             a skip status if this channel will not answer, else null
//   startTyping(chatId, state),   resolves to stop(); stop.resume() shows it again
//   react(job, emoji),
//   sendReply(job, text),         throws if it could not be sent
//   sendVoice(job, audio),        { base64, mimetype }; throws if it could not be sent
//   sendMedia(job, attachment),   photo, voice or file (media.js); a
//                                 channel that cannot says sendsMedia: false
//   sendAsOwner(contactId, text), dashboard messages and approved drafts
//   contactIds(contactId),        every id the same person is known by
//   notifyOwner(text)             a note to the owner's own chat; throws if impossible
// }
import { platformOf, PLATFORM_LABELS } from './ids.js';
import logger from '../logger.js';

const adapters = new Map();

export function registerPlatform(adapter) {
  adapters.set(adapter.platform, adapter);
}

export const getPlatform = (platform) => adapters.get(platform) || null;

export const adapterFor = (contactId) => getPlatform(platformOf(contactId));

export const canSendMedia = (adapter) => Boolean(adapter?.sendMedia) && adapter.sendsMedia !== false;
export const canSendDocument = (adapter) => canSendMedia(adapter) && adapter.sendsDocuments !== false;

export const platformConnected = (platform) => Boolean(getPlatform(platform)?.isConnected());

export const notConnected = (contactId) => ({
  ok: false,
  status: 409,
  error: `${PLATFORM_LABELS[platformOf(contactId)]} is not connected right now.`
});

// Summaries, reminders and urgent alerts go to the owner on one channel: the
// preferred one first, then any other that can take it. WhatsApp's "Message
// yourself" is the default.
export async function sendOwnerNote(text, { prefer = 'whatsapp' } = {}) {
  const order = [...new Set([prefer, 'whatsapp', 'telegram'])];
  let failure = new Error('No messaging channel is connected');
  for (const platform of order) {
    const adapter = getPlatform(platform);
    if (!adapter) continue;
    try {
      await adapter.notifyOwner(text);
      return platform;
    } catch (err) {
      failure = err;
      logger.debug({ platform, err: err?.message || err }, 'Owner note not delivered here');
    }
  }
  throw failure;
}
