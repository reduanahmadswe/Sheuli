// What happens to a message once a channel has received it, the same for every
// channel: contact and history, voice and image reading, reminders, urgent
// alerts, the blacklist / schedule / rate / credit checks, calendar-aware AI
// replies, drafts, and sending. Channels plug in through platforms/registry.js.
import config from './config.js';
import { autoInvoice, getInvoiceSettings, invoiceCaption } from './invoices.js';
import { voiceSettings } from './account.js';
import logger from './logger.js';
import { generateReply, describeImage } from './ai.js';
import { loadAttachment } from './media.js';
import { invoiceAttachment } from './invoicePdf.js';
import { isAssistantActive } from './schedule.js';
import { isCostLimitReached, recordApiCost, recordExtraCost } from './costGuard.js';
import { hasCredit } from './credits.js';
import { transcribeAudioMedia, generateVoiceReplyAudio } from './services/voiceHandler.js';
import { getCurrentActivity, getActivitySystemInstruction, isEmergencyMessage } from './modes.js';
import { typingDelayMs, isOwnerActive, createBurstBuffer, createThrottle, burstDelayMs } from './conversation.js';
import { quietReaction, splitReply } from './personal.js';
import { learnFromChat } from './memory.js';
import { detectReminder } from './reminders.js';
import { notify } from './push.js';
import { calendarService } from './services/calendar.js';
import { awaitingConfirmation, setOrdersIo } from './orders.js';
import { imageShopHints } from './shop.js';
import { availabilityContext } from './availability.js';
import { platformOf, PLATFORM_LABELS } from './platforms/ids.js';
import { adapterFor, notConnected, sendOwnerNote, canSendMedia, canSendDocument } from './platforms/registry.js';
import { flagNeedsOwner, clearNeedsOwner, isTakenOver, ownerNote } from './handoff.js';
import { handleBroadcastReply } from './broadcast.js';
import {
  upsertContact,
  touchContact,
  getContact,
  logMessage,
  getRecentConversation,
  getAllSettings,
  isIntroDue,
  setIntroSent,
  countRepliesInLastHour,
  markOwnerReplied,
  saveDraft,
  getDraft,
  takeDraft,
  discardDraftsFor,
  addReminder,
  getDb
} from './db.js';

let ioRef = null;

export function setPipelineIo(io) {
  ioRef = io;
  setOrdersIo(io);
}

// Overridable so tests do not wait for human-like pauses.
const timing = {
  burstDelay: burstDelayMs,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

export function setPipelineTiming(overrides) {
  Object.assign(timing, overrides);
}

// A per-chat busy lock: messages arriving while a reply is in progress wait in
// pendingJobs and are answered together right after it.
const busyContacts = new Set();
const pendingJobs = new Map();
const bufferedChats = new Set();
// New messages wait here briefly so a burst is answered once.
const incomingBursts = createBurstBuffer({
  delay: () => {
    const seconds = getAllSettings().mergeWindowSeconds;
    return seconds > 0 ? seconds * 1000 : timing.burstDelay();
  },
  onFlush: (chatId, jobs) => {
    bufferedChats.delete(chatId);
    enqueueReply(mergeJobs(chatId, jobs, jobs[0].priorContact)).catch((err) => {
      logger.error({ err: err?.message || err }, 'Unhandled error while replying');
    });
  }
});
const shouldAlertOwner = createThrottle(15 * 60000);

function cancelPending(chatId) {
  incomingBursts.cancel(chatId);
  bufferedChats.delete(chatId);
  pendingJobs.delete(chatId);
}

// A channel that is shutting down or switching account forgets what it was
// about to answer. Without a platform, everything is forgotten.
export function dropPending(platform) {
  for (const chatId of new Set([...bufferedChats, ...pendingJobs.keys()])) {
    if (!platform || platformOf(chatId) === platform) cancelPending(chatId);
  }
}

export function isBusy() {
  return bufferedChats.size > 0 || busyContacts.size > 0;
}

export function emitMessage(event) {
  ioRef?.emit('message:new', { createdAt: new Date().toISOString(), ...event });
}

// Logs (and shows on the dashboard) a message that was not answered.
export function logSkip(contactId, status, contactName = contactId) {
  logMessage({ contactId, contactName, direction: 'out', body: '', status });
  emitMessage({ contactId, contactName, direction: 'out', body: '', status });
}

export const ownerIsChatting = (chatId, settings = getAllSettings()) =>
  isOwnerActive(getContact(chatId)?.owner_replied_at, settings.ownerPauseMinutes);

const isRefused = (contact) => Boolean(contact?.blacklisted) || Boolean(contact && adapterFor(contact.id)?.refuses?.(contact));

// "ok", "thanks" or "bye" after an answer needs no more words.
function closingReaction(body, history, settings) {
  if (!settings.quietEndings) return null;
  const quiet = quietReaction(body);
  if (!quiet) return null;
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const answeredLately = history.some(
    (m) => m.direction === 'out' && Date.parse(`${String(m.created_at).replace(' ', 'T')}Z`) > dayAgo
  );
  return quiet.needsEarlierReply && !answeredLately ? null : quiet;
}

// ── Receiving ───────────────────────────────────────────────────────────

// `content` is the text to store (a label such as "[Image]" for attachments).
// `kind` 'voice' or 'image' is read by AI, through loadMedia(), which resolves
// to { data: base64, mimetype } or null. Anything in `extra` travels with the
// job back to the channel (its own message object, other ids…).
export async function receiveMessage({
  chatId,
  contactName = null,
  contactNumber = null,
  content,
  kind = null,
  caption = '',
  durationSec = 0,
  loadMedia = async () => null,
  mediaFile = '',
  extra = {}
}) {
  // Snapshot the contact BEFORE touching last_message_at, so the 24h-inactivity
  // check for re-introduction compares against the *previous* message, not this one.
  const priorContact = getContact(chatId);

  upsertContact({ id: chatId, name: contactName, number: contactNumber, isGroup: false });
  touchContact(chatId);
  const current = getContact(chatId);

  let incomingBody = content;
  let isVoice = false;
  let voiceTranscript = null;

  // Media reading (voice, images) costs money, so only do it when a reply can
  // actually go out: assistant active, contact allowed, credit left.
  const canSpend = () =>
    !isRefused(current) &&
    !isTakenOver(current) &&
    !ownerIsChatting(chatId) &&
    isAssistantActive(getAllSettings()) &&
    hasCredit() &&
    !isCostLimitReached();

  if (kind === 'voice') {
    try {
      isVoice = true;
      const media = canSpend() ? await loadMedia() : null;
      if (media && media.data) {
        voiceTranscript = await transcribeAudioMedia(media);
        // whisper-1: $0.006 per minute.
        const minutes = Math.max(1, Number(durationSec) || 30) / 60;
        recordExtraCost(minutes * 0.006, 'voice').catch(() => {});
      }
      incomingBody = voiceTranscript ? `[Voice Note Transcribed]: "${voiceTranscript}"` : '[Voice Note Received]';
    } catch (voiceErr) {
      logger.warn({ err: voiceErr?.message || voiceErr, chatId }, 'Voice note transcription failed');
      incomingBody = '[Voice Note Received]';
    }
  }

  // Image reading (low-detail vision, ~$0.0005 per image).
  if (kind === 'image' && canSpend()) {
    try {
      const media = await loadMedia();
      if (media?.data && /^image\//.test(media.mimetype || '')) {
        const seen = await describeImage(media, caption, PLATFORM_LABELS[platformOf(chatId)], { productNames: imageShopHints(), matching: getAllSettings().imageMatching });
        if (seen) {
          recordApiCost(seen.model, seen.promptTokens, seen.completionTokens, 'image', seen.cachedTokens).catch(() => {});
          const description = mediaFile ? seen.description.replaceAll(']', ')') : seen.description;
          incomingBody = `[Image: ${description}]${caption ? ` ${caption}` : ''}`;
        }
      }
    } catch (imageErr) {
      logger.warn({ err: imageErr?.message || imageErr, chatId }, 'Image reading failed');
    }
  }

  // Snapshot conversation history BEFORE logging this incoming message,
  // so it isn't counted twice (once from history, once as the new prompt).
  const history = getRecentConversation(chatId, config.defaults.memoryLength);

  logMessage({ contactId: chatId, contactName, direction: 'in', body: incomingBody, status: 'received', media: mediaFile });
  emitMessage({ contactId: chatId, contactName, direction: 'in', body: incomingBody, status: 'received', isVoice, voiceTranscript, media: mediaFile });

  const who = contactName || current?.name || (platformOf(chatId) === 'whatsapp' ? `+${contactNumber}` : contactNumber || chatId);
  // "STOP" after a broadcast unsubscribes; nothing else happens with it.
  if (await handleBroadcastReply({ chatId, contact: current, body: incomingBody, extra })) return;
  noteReminder({ chatId, who, incomingBody, contact: current });
  await alertOwnerIfUrgent({ chatId, contactName, who, incomingBody, contact: current });

  bufferedChats.add(chatId);
  incomingBursts.add(chatId, { ...extra, chatId, contactName, incomingBody, isVoice, history, priorContact, count: 1 });
}

// "kal 5 tay call dio" becomes a reminder for the owner.
function noteReminder({ chatId, who, incomingBody, contact }) {
  const settings = getAllSettings();
  if (!settings.remindersEnabled || isRefused(contact)) return;
  const when = detectReminder(incomingBody, new Date(), settings.timezone);
  if (!when) return;
  const added = addReminder({ contactId: chatId, contactName: who, text: incomingBody, dueAt: when.at });
  if (added) ioRef?.emit('reminders:updated');
}

// An urgent-sounding message while the assistant is answering for the owner is
// copied to the owner's own chat and flagged on the dashboard.
async function alertOwnerIfUrgent({ chatId, contactName, who, incomingBody, contact }) {
  const settings = getAllSettings();
  if (!isEmergencyMessage(incomingBody)) return;
  if (isRefused(contact) || !isAssistantActive(settings) || ownerIsChatting(chatId, settings)) return;
  if (!shouldAlertOwner(chatId)) return;

  logger.warn({ chatId }, 'Urgent message detected — alerting the owner');
  notify('urgent', who).catch(() => {});
  ioRef?.emit('emergency:alert', { chatId, contactName, message: incomingBody });
  try {
    await sendOwnerNote(`*জরুরি মেসেজ হতে পারে*\n${who}: "${incomingBody.slice(0, 200)}"`, { prefer: platformOf(chatId) });
  } catch (err) {
    logger.warn({ err: err?.message || err }, 'Could not send the urgent-message alert');
  }
}

// ── Replying ────────────────────────────────────────────────────────────

async function enqueueReply(job) {
  const { chatId } = job;
  if (busyContacts.has(chatId)) {
    pendingJobs.set(chatId, [...(pendingJobs.get(chatId) || []), job]);
    return;
  }
  busyContacts.add(chatId);
  try {
    let current = job;
    while (current && !adapterFor(chatId)?.isPaused?.()) {
      await replyToContact(current);
      current = takePendingJob(chatId);
    }
  } finally {
    busyContacts.delete(chatId);
    pendingJobs.delete(chatId);
  }
}

// Merges everything that queued up into one job, answered with a single reply.
function takePendingJob(chatId) {
  const jobs = pendingJobs.get(chatId);
  if (!jobs?.length) return null;
  pendingJobs.delete(chatId);
  return mergeJobs(chatId, jobs, getContact(chatId));
}

function mergeJobs(chatId, jobs, priorContact) {
  const count = jobs.reduce((total, j) => total + j.count, 0);

  // These messages are already logged, so drop them from the history or the
  // model would see each of them twice.
  const history = getRecentConversation(chatId, config.defaults.memoryLength);
  let toDrop = count;
  for (let i = history.length - 1; i >= 0 && toDrop > 0; i -= 1) {
    if (history[i].direction === 'in') {
      history.splice(i, 1);
      toDrop -= 1;
    }
  }

  return {
    ...jobs[jobs.length - 1],
    incomingBody: jobs.map((j) => j.incomingBody).join('\n'),
    mentionedSelf: jobs.some((j) => j.mentionedSelf),
    isVoice: jobs.some((j) => j.isVoice),
    history,
    priorContact,
    count
  };
}

async function replyToContact(job) {
  const { chatId, contactName, incomingBody, isVoice, history, priorContact } = job;
  const adapter = adapterFor(chatId);
  if (!adapter) return;
  const settings = getAllSettings();
  const contact = getContact(chatId);
  const recordSkip = (status) => logSkip(chatId, status, contactName);

  if (contact?.blacklisted) {
    recordSkip('blacklisted');
    return;
  }

  if (contact?.is_group && (!settings.whatsappGroupsEnabled || !contact.group_enabled)) {
    recordSkip('skipped-group-disabled');
    return;
  }
  if (contact?.is_group && contact.group_mention_only && !job.mentionedSelf) {
    recordSkip('skipped-group-not-mentioned');
    return;
  }

  const refusal = contact && adapter.refuses?.(contact);
  if (refusal) {
    recordSkip(refusal);
    return;
  }

  if (ownerIsChatting(chatId, settings)) {
    recordSkip('skipped-owner-active');
    return;
  }

  // The owner took this chat over from the dashboard.
  if (isTakenOver(contact)) {
    recordSkip('skipped-taken-over');
    return;
  }

  if (!isAssistantActive(settings)) {
    recordSkip(settings.mode === 'schedule' ? 'skipped-outside-schedule' : 'skipped');
    return;
  }

  // "ok" answering an order summary is a yes, not a goodbye.
  const closing = awaitingConfirmation(chatId) ? null : closingReaction(incomingBody, history, settings);
  if (closing) {
    // In approval mode nothing goes out by itself, not even a reaction.
    if (settings.draftMode) {
      recordSkip('skipped');
      return;
    }
    if (settings.emojiEnabled !== false) {
      await timing.sleep(1000 + Math.random() * 2000);
      try {
        await adapter.react(job, closing.emoji);
      } catch (err) {
        logger.warn({ err: err?.message || err, chatId }, 'Could not react to the message');
      }
    }
    recordSkip('reacted');
    return;
  }

  const rateLimit = settings.rateLimitPerHour ?? config.defaults.rateLimitPerHour;
  if (rateLimit > 0 && countRepliesInLastHour(chatId) >= rateLimit) {
    recordSkip('rate_limited');
    return;
  }

  if (!hasCredit()) {
    recordSkip('skipped-no-credit');
    return;
  }

  if (isCostLimitReached()) {
    recordSkip('skipped-cost-limit');
    return;
  }

  const introDue = isIntroDue(priorContact);

  // Real-time priority activity (calendar → mode).
  const events = await calendarService().eventsForReply();
  const shown = voiceSettings(settings);
  const currentActivity = getCurrentActivity(shown, getDb(), new Date(), events);
  const activityContext = getActivitySystemInstruction(currentActivity, shown);
  const scheduleContext = availabilityContext(shown, events);

  const write = async () => {
    const result = await generateReply({
      contactId: chatId,
      contactName: contactName || contact?.name || '',
      incomingBody,
      history,
      isFirstReply: introDue,
      currentActivity,
      activityContext,
      modeContext: activityContext,
      scheduleContext,
      // A draft is text only: photos go out with replies sent straight away.
      canPhoto: !settings.draftMode && canSendMedia(adapter)
    });
    recordApiCost(result.model, result.promptTokens, result.completionTokens, 'chat', result.cachedTokens).catch((err) => {
      logger.warn({ err: err?.message || err }, 'Failed to record API cost');
    });
    return result;
  };

  if (settings.draftMode) {
    try {
      const drafted = await write();
      if (ownerIsChatting(chatId)) {
        recordSkip('skipped-owner-active');
        return;
      }
      const { reply, askOwner } = drafted;
      saveDraft({ contactId: chatId, contactName, incoming: incomingBody, reply });
      notify('draft', contactName || '').catch(() => {});
      recordSkip('drafted');
      ioRef?.emit('drafts:updated');
      if (askOwner) await askTheOwner({ chatId, contactName, contact, question: incomingBody, note: askOwner });
    } catch (err) {
      logger.error({ err: err?.message || err, contactId: chatId }, 'Failed to write a draft');
      recordSkip('error');
    }
    return;
  }

  const voiceMode = settings.voiceReplyMode || 'auto';
  const shouldSendVoiceReply = voiceMode === 'voice' || (voiceMode === 'auto' && isVoice);

  // Shown from the moment work starts until the reply has gone out.
  const startedAt = Date.now();
  // Once, to someone who has never written before.
  if (!priorContact) await sendWelcome(adapter, job, settings);
  const stopTyping = await adapter.startTyping(chatId, shouldSendVoiceReply ? 'recording' : 'typing');

  try {
    const written = await write();
    const { promptTokens, completionTokens, askOwner } = written;
    // The owner's own holding line, when the assistant has to ask them.
    const reply = askOwner && settings.holdingMessage ? settings.holdingMessage : written.reply;

    const parts = shouldSendVoiceReply ? [reply] : splitReply(reply);
    await timing.sleep(typingDelayMs(parts[0], Date.now() - startedAt));

    // The owner may have answered while this was being written.
    if (ownerIsChatting(chatId)) {
      recordSkip('skipped-owner-active');
      return;
    }

    let sentSuccess = false;
    let lastErr = null;

    // Channels that cannot send voice (Messenger, Instagram) skip paying for it.
    if (shouldSendVoiceReply && adapter.sendsVoice !== false) {
      try {
        const audio = await generateVoiceReplyAudio(reply, settings.ttsVoice || 'nova');
        if (audio) {
          // tts-1: $15 per 1M characters.
          recordExtraCost((reply.length * 15) / 1_000_000, 'tts').catch(() => {});
          await adapter.sendVoice(job, audio);
          sentSuccess = true;
        }
      } catch (voiceReplyErr) {
        logger.warn({ err: voiceReplyErr?.message || voiceReplyErr }, 'Voice TTS reply failed, falling back to text');
      }
    }

    let sentText = reply;
    if (!sentSuccess) {
      // A voice reply that fell back to text is still split like any other.
      const texts = shouldSendVoiceReply ? [reply] : parts;
      const delivered = [];
      for (const [index, text] of texts.entries()) {
        if (index > 0) {
          await stopTyping.resume();
          await timing.sleep(typingDelayMs(text));
          if (ownerIsChatting(chatId)) break;
        }
        try {
          await adapter.sendReply(job, text);
        } catch (err) {
          lastErr = err;
          break;
        }
        delivered.push(text);
      }
      sentSuccess = delivered.length > 0;
      if (delivered.length < texts.length) sentText = delivered.join(' ');
    }

    if (!sentSuccess) {
      throw lastErr || new Error('All reply candidates failed');
    }

    if (introDue) setIntroSent(chatId, true);

    logMessage({ contactId: chatId, contactName, direction: 'out', body: sentText, status: 'replied', promptTokens, completionTokens });
    emitMessage({ contactId: chatId, contactName, direction: 'out', body: sentText, status: 'replied' });
    for (const photo of written.photos || []) await sendFile(adapter, job, photo.file, photo.caption);
    ioRef?.emit('stats:updated');
    if (written.placedOrderId) await sendOrderInvoice(adapter, job, written);
    if (askOwner) await askTheOwner({ chatId, contactName, contact, question: incomingBody, note: askOwner });
    // Runs on its own: the chat does not wait for it.
    learnFromChat(chatId).catch((err) => logger.warn({ err: err?.message || err }, 'Contact memory failed'));
  } catch (err) {
    logger.error({ err: err?.message || err, contactId: chatId }, 'Failed to generate/send reply');
    recordSkip('error');
  } finally {
    await stopTyping();
  }
}

async function sendWelcome(adapter, job, settings) {
  const { chatId, contactName } = job;
  const text = settings.welcomeMessage;
  if (text) {
    try {
      await adapter.sendReply(job, text);
      logMessage({ contactId: chatId, contactName, direction: 'out', body: text, status: 'replied' });
      emitMessage({ contactId: chatId, contactName, direction: 'out', body: text, status: 'replied' });
    } catch (err) {
      logger.warn({ err: err?.message || err, chatId }, 'Welcome message could not be sent');
    }
  }
  if (settings.welcomeMedia) await sendFile(adapter, job, settings.welcomeMedia);
}

// A photo or voice clip, on channels that can send one. A failure never undoes
// the reply that went with it.
async function sendFile(adapter, job, file, caption = '') {
  const { chatId, contactName } = job;
  if (!canSendMedia(adapter)) return;
  try {
    const attachment = loadAttachment(file, { caption });
    if (!attachment) return;
    await adapter.sendMedia(job, attachment);
    const body = attachment.kind === 'image' ? (caption ? `[Photo: ${caption}]` : '[Photo]') : '[Voice message]';
    logMessage({ contactId: chatId, contactName, direction: 'out', body, status: 'replied', media: file });
    emitMessage({ contactId: chatId, contactName, direction: 'out', body, status: 'replied', media: file });
  } catch (err) {
    logger.warn({ err: err?.message || err, chatId }, 'The file could not be sent');
  }
}

// The invoice for the order that reply just placed. A problem here never
// undoes the reply or the order.
async function sendOrderInvoice(adapter, job, written) {
  const { chatId, contactName } = job;
  try {
    await autoInvoice(written.placedOrderId, {
      contactId: chatId,
      language: written.language,
      deliver: async (text, invoice) => {
        const pdf = canSendDocument(adapter) ? await invoiceAttachment(invoice, getInvoiceSettings(), { language: written.language, caption: invoiceCaption(invoice, written.language) }) : null;
        // The PDF, or the same invoice as text if it cannot go.
        const sent = pdf ? await adapter.sendMedia(job, pdf).then(() => true, (err) => {
          logger.warn({ err: err?.message || err, chatId }, 'The invoice PDF was not accepted');
          return false;
        }) : false;
        if (!sent) await adapter.sendReply(job, text);
        logMessage({ contactId: chatId, contactName, direction: 'out', body: text, status: 'replied' });
        emitMessage({ contactId: chatId, contactName, direction: 'out', body: text, status: 'replied' });
      }
    });
  } catch (err) {
    logger.warn({ err: err?.message || err, chatId }, 'The invoice could not be sent');
  }
}

// The AI could not answer: flag the chat and tell the owner on their phone and
// in their own chat. Never throws.
async function askTheOwner({ chatId, contactName, contact, question, note }) {
  const settings = getAllSettings();
  if (settings.askOwnerEnabled === false) return;
  const who = contactName || contact?.name || contact?.number || chatId;
  try {
    flagNeedsOwner(chatId, note);
    logger.info({ chatId }, 'The assistant asked the owner for help');
    ioRef?.emit('handoff:updated', { contactId: chatId, contactName: who, note });
    notify('handoff', `${who}: ${note}`).catch(() => {});
    await sendOwnerNote(ownerNote({ who, question, note }), { prefer: platformOf(chatId) });
  } catch (err) {
    logger.warn({ err: err?.message || err, chatId }, 'Could not tell the owner about an unanswered question');
  }
}

// ── The owner's side ────────────────────────────────────────────────────

// The owner wrote to a contact: remember what they said and stay out of that
// chat for a while. `ids` lists every id the same person is known by.
export function recordOwnerReply(contact, ids, body) {
  logMessage({ contactId: contact.id, contactName: contact.name, direction: 'out', body, status: 'owner' });
  let hadDraft = false;
  let answered = false;
  for (const id of new Set([contact.id, ...ids])) {
    markOwnerReplied(id);
    // The owner answered what the assistant could not.
    answered = clearNeedsOwner(id) || answered;
    // Whatever was still waiting for an answer has now been answered.
    cancelPending(id);
    hadDraft = discardDraftsFor(id) || hadDraft;
  }
  if (hadDraft) ioRef?.emit('drafts:updated');
  if (answered) ioRef?.emit('handoff:updated', { contactId: contact.id });
  emitMessage({ contactId: contact.id, contactName: contact.name, direction: 'out', body, status: 'owner' });
}

// The owner typing on the dashboard is the owner replying.
export async function sendFromDashboard(contactId, text) {
  const adapter = adapterFor(contactId);
  if (!adapter?.isConnected()) return notConnected(contactId);
  try {
    await adapter.sendAsOwner(contactId, text);
  } catch (err) {
    logger.warn({ err: err?.message || err, contactId }, 'Dashboard message could not be sent');
    return { ok: false, status: 502, error: `${PLATFORM_LABELS[adapter.platform]} did not accept the message.` };
  }
  recordOwnerReply(getContact(contactId), await adapter.contactIds(contactId), text);
  return { ok: true };
}

// The same, with a file. Returns ok: false when this chat cannot take one.
export async function sendFileFromDashboard(contactId, attachment, record) {
  const adapter = adapterFor(contactId);
  if (!adapter?.isConnected() || !canSendDocument(adapter)) return { ok: false };
  try {
    await adapter.sendMedia({ chatId: contactId }, attachment);
  } catch (err) {
    logger.warn({ err: err?.message || err, contactId }, 'The file could not be sent');
    return { ok: false };
  }
  recordOwnerReply(getContact(contactId), await adapter.contactIds(contactId), record);
  return { ok: true };
}

// Sends an approved draft, with the owner's edits if any.
export async function sendDraft(draftId, editedText) {
  const waiting = getDraft(draftId);
  if (!waiting) return { ok: false, status: 404, error: 'This draft is no longer waiting.' };
  const adapter = adapterFor(waiting.contact_id);
  if (!adapter?.isConnected()) return notConnected(waiting.contact_id);
  const draft = takeDraft(draftId);
  if (!draft) return { ok: false, status: 404, error: 'This draft is no longer waiting.' };

  const text = editedText ?? draft.reply;
  try {
    await adapter.sendAsOwner(draft.contact_id, text);
  } catch (err) {
    saveDraft({ contactId: draft.contact_id, contactName: draft.contact_name, incoming: draft.incoming, reply: draft.reply });
    logger.warn({ err: err?.message || err, contactId: draft.contact_id }, 'Draft could not be sent');
    ioRef?.emit('drafts:updated');
    return { ok: false, status: 502, error: `${PLATFORM_LABELS[adapter.platform]} did not accept the message.` };
  }

  setIntroSent(draft.contact_id, true);
  logMessage({ contactId: draft.contact_id, contactName: draft.contact_name, direction: 'out', body: text, status: 'replied' });
  ioRef?.emit('drafts:updated');
  emitMessage({ contactId: draft.contact_id, contactName: draft.contact_name, direction: 'out', body: text, status: 'replied' });
  ioRef?.emit('stats:updated');
  learnFromChat(draft.contact_id).catch((err) => logger.warn({ err: err?.message || err }, 'Contact memory failed'));
  return { ok: true };
}
