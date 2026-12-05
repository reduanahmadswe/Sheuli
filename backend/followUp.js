// Writing to a customer later, on a business account: messages the owner
// schedules (with saved templates), and the follow-up agent that reminds
// someone who asked about buying and then went quiet. Neither pauses the AI.
// Meta's 24 hour window, STOP, blocked and taken-over chats are respected.
import logger from './logger.js';
import { openai } from './ai.js';
import { getDb, getAllSettings, getSetting, setSetting, getContact, logMessage, getRecentConversation } from './db.js';
import { accountProfile } from './account.js';
import { businessContext } from './business.js';
import { personalize, windowOpen } from './broadcast.js';
import { adapterFor } from './platforms/registry.js';
import { platformOf, PLATFORM_LABELS } from './platforms/ids.js';
import { emitMessage, ownerIsChatting } from './pipeline.js';
import { isAssistantActive, getZonedParts, toSqliteUtc } from './schedule.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { cachedTokensOf } from './models.js';
import { CatalogError } from './sheetParse.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MAX_TEXT = 1000;
const MAX_TEMPLATES = 20;
const MAX_PENDING = 200;
const MAX_AHEAD_DAYS = 90;
// One follow-up per person in this long.
const REST_DAYS = 7;
// How long after the "after" time a quiet chat is still worth a reminder.
const STALE_HOURS = 48;
const INTEREST = /price|pric|dam\b|koto|order|kinbo|nibo|nite|stock|available|size|colou?r|delivery|buy|দাম|কত|অর্ডার|কিনব|নিব|নিতে|স্টক|সাইজ|কালার|ডেলিভারি|\[Image:/i;

const db = () => getDb();
const isMeta = (id) => ['messenger', 'instagram'].includes(platformOf(id));
// The website widget has no way to reach a visitor who left.
const reachable = (contact) => Boolean(contact) && !contact.is_group && !contact.id.startsWith('web:') && !/@(broadcast|newsletter)$|^status@/.test(contact.id);

// ── Follow-up agent: settings ───────────────────────────────────────────

const DEFAULTS = { enabled: false, afterHours: 20, dailyLimit: 10, fromHour: 10, toHour: 20, instructions: '' };

export const followUpSettings = () => ({ ...DEFAULTS, ...getSetting('followUpSettings', {}) });

export function saveFollowUpSettings(input = {}) {
  const next = followUpSettings();
  const whole = (value, min, max, error) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw new CatalogError(error);
    return n;
  };
  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  if (input.afterHours !== undefined) next.afterHours = whole(input.afterHours, 2, 72, 'Hours of silence must be from 2 to 72.');
  if (input.dailyLimit !== undefined) next.dailyLimit = whole(input.dailyLimit, 1, 50, 'Follow-ups a day must be from 1 to 50.');
  if (input.fromHour !== undefined) next.fromHour = whole(input.fromHour, 0, 23, 'Choose an hour of the day.');
  if (input.toHour !== undefined) next.toHour = whole(input.toHour, 1, 24, 'Choose an hour of the day.');
  if (next.fromHour >= next.toHour) throw new CatalogError('The end hour must be after the start hour.');
  if (input.instructions !== undefined) next.instructions = String(input.instructions || '').trim().slice(0, 500);
  setSetting('followUpSettings', next);
  return next;
}

export const followUpsInLastDay = (now = new Date()) =>
  db().prepare("SELECT COUNT(*) AS n FROM followups WHERE status = 'sent' AND created_at >= ?").get(toSqliteUtc(new Date(now - DAY))).n;

export const recentFollowUps = (limit = 20) =>
  db()
    .prepare(
      `SELECT f.id, f.contact_id AS contactId, f.status, f.text, f.created_at AS createdAt, c.name, c.number
       FROM followups f LEFT JOIN contacts c ON c.id = f.contact_id
       WHERE f.status = 'sent' ORDER BY f.id DESC LIMIT ?`
    )
    .all(limit);

// ── Follow-up agent: who and what ───────────────────────────────────────

export function followUpCandidate(now = new Date(), settings = followUpSettings(), since = '') {
  const oldest = toSqliteUtc(new Date(now - (settings.afterHours + STALE_HOURS) * HOUR));
  const latest = toSqliteUtc(new Date(now - settings.afterHours * HOUR));
  const rest = toSqliteUtc(new Date(now - REST_DAYS * DAY));
  const contacts = db()
    .prepare(
      `SELECT * FROM contacts WHERE is_group = 0 AND blacklisted = 0 AND opted_out_at IS NULL AND ai_paused = 0
       AND needs_owner_at IS NULL AND last_message_at >= ? ORDER BY last_message_at`
    )
    .all(oldest > since ? oldest : since);

  return contacts.find((contact) => {
    if (!reachable(contact)) return false;
    const adapter = adapterFor(contact.id);
    if (!adapter?.isConnected() || adapter.refuses?.(contact)) return false;
    if (ownerIsChatting(contact.id)) return false;
    if (isMeta(contact.id) && !windowOpen(contact.id)) return false;
    const history = getRecentConversation(contact.id, 6);
    // Only after the assistant's own answer: an unanswered message or the
    // owner's own words are the owner's to follow up.
    const last = history.at(-1);
    if (last?.direction !== 'out' || last.status !== 'replied') return false;
    const incoming = history.filter((m) => m.direction === 'in');
    const asked = incoming.at(-1);
    if (!asked || asked.created_at > latest || asked.created_at < oldest) return false;
    if (!incoming.slice(-3).some((m) => INTEREST.test(m.body || ''))) return false;
    if (db().prepare('SELECT 1 FROM orders WHERE contact_id = ? AND created_at >= ?').get(contact.id, rest)) return false;
    return !db().prepare('SELECT 1 FROM followups WHERE contact_id = ? AND created_at >= ?').get(contact.id, rest);
  }) || null;
}

async function writeFollowUp(contact, settings) {
  const all = getAllSettings();
  const { business } = accountProfile();
  const history = getRecentConversation(contact.id, 6)
    .map((m) => `${m.direction === 'in' ? 'Customer' : 'Business'}: ${String(m.body || '').slice(0, 300)}`)
    .join('\n');
  const completion = await openai.chat.completions.create({
    model: all.model,
    max_tokens: 150,
    temperature: 0.5,
    messages: [
      {
        role: 'system',
        content:
          `You write for ${business?.name || 'a business'}.\n${business ? businessContext(business) : ''}\n` +
          'A customer asked about buying and then went quiet. Write ONE short, polite follow-up in the language and script the customer used. ' +
          'Mention what they asked about. Invent no price, discount, stock or deadline, and do not pressure them. ' +
          'Answer exactly SKIP if they said no, said goodbye, already ordered, complained, asked to be left alone, or were not really interested.' +
          (settings.instructions ? `\nThe owner adds: ${settings.instructions}` : '')
      },
      { role: 'user', content: history }
    ]
  });
  recordApiCost(all.model, completion.usage?.prompt_tokens || 0, completion.usage?.completion_tokens || 0, 'chat', cachedTokensOf(completion.usage)).catch(() => {});
  const text = (completion.choices?.[0]?.message?.content || '').trim();
  return !text || /^["'*\s]*skip\b/i.test(text) ? null : text.slice(0, MAX_TEXT);
}

async function deliver(contact, text) {
  await adapterFor(contact.id).sendAsOwner(contact.id, text);
  // 'replied' keeps it in the history, so the AI knows what was said.
  logMessage({ contactId: contact.id, contactName: contact.name, direction: 'out', body: text, status: 'replied' });
  emitMessage({ contactId: contact.id, contactName: contact.name, direction: 'out', body: text, status: 'replied' });
}

// At most one person each time it runs (once a minute).
export async function runFollowUpAgent(now = new Date()) {
  const profile = accountProfile();
  if (profile.accountType !== 'business') return null;
  const settings = followUpSettings();
  if (!settings.enabled) return null;
  const all = getAllSettings();
  // In approval mode nothing goes out by itself.
  if (all.draftMode || !isAssistantActive(all, now)) return null;
  const hour = Number(getZonedParts(now, all.timezone).time.slice(0, 2));
  if (hour < settings.fromHour || hour >= settings.toHour) return null;
  if (followUpsInLastDay(now) >= settings.dailyLimit || !hasCredit() || isCostLimitReached()) return null;
  const contact = followUpCandidate(now, settings, profile.since || '');
  if (!contact) return null;

  // Recorded first: whatever happens, this person is not tried again soon.
  const id = db().prepare("INSERT INTO followups (contact_id, created_at) VALUES (?, ?)").run(contact.id, toSqliteUtc(now)).lastInsertRowid;
  const finish = (status, text = '') => {
    db().prepare('UPDATE followups SET status = ?, text = ? WHERE id = ?').run(status, text, id);
    return { contactId: contact.id, status, text };
  };
  try {
    const text = await writeFollowUp(contact, settings);
    if (!text) return finish('skipped');
    await deliver(contact, text);
    return finish('sent', text);
  } catch (err) {
    logger.warn({ err: err?.message || err, contactId: contact.id }, 'Follow-up not sent');
    return finish('failed');
  }
}

// ── Saved templates ─────────────────────────────────────────────────────

export const listTemplates = () => getSetting('messageTemplates', []);

export function saveTemplates(list) {
  if (!Array.isArray(list)) throw new CatalogError('Send a list of templates.');
  if (list.length > MAX_TEMPLATES) throw new CatalogError('You can save up to 20 templates.');
  const next = list.map((t) => {
    const name = String(t?.name || '').trim().slice(0, 40);
    const text = String(t?.text || '').trim();
    if (!name || !text) throw new CatalogError('Every template needs a name and a message.');
    if (text.length > MAX_TEXT) throw new CatalogError('The message must be 1000 characters or fewer.');
    return { name, text };
  });
  setSetting('messageTemplates', next);
  return next;
}

// ── Scheduled messages ──────────────────────────────────────────────────

const scheduledRow = (r) => ({
  id: r.id,
  contactId: r.contact_id,
  name: r.name,
  number: r.number,
  text: r.text,
  dueAt: r.due_at,
  status: r.status,
  error: r.error
});

export const listScheduled = (limit = 50) =>
  db()
    .prepare(
      `SELECT m.*, c.name, c.number FROM customer_messages m LEFT JOIN contacts c ON c.id = m.contact_id
       ORDER BY (m.status = 'pending') DESC, CASE WHEN m.status = 'pending' THEN m.due_at END, m.id DESC LIMIT ?`
    )
    .all(limit)
    .map(scheduledRow);

export function reachableContacts() {
  return db()
    .prepare('SELECT * FROM contacts WHERE blacklisted = 0 AND opted_out_at IS NULL ORDER BY last_message_at DESC NULLS LAST LIMIT 500')
    .all()
    .filter(reachable)
    .map((c) => ({ id: c.id, name: c.name, number: c.number, platform: PLATFORM_LABELS[platformOf(c.id)] }));
}

export function scheduleMessage({ contactId, text, dueAt } = {}, now = new Date()) {
  const contact = getContact(String(contactId || ''));
  if (!reachable(contact)) throw new CatalogError('Choose who to send it to.');
  if (contact.opted_out_at || contact.blacklisted) throw new CatalogError('This person does not want messages.');
  const body = String(text || '').trim();
  if (!body) throw new CatalogError('Write the message first.');
  if (body.length > MAX_TEXT) throw new CatalogError('The message must be 1000 characters or fewer.');
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime()) || due <= now) throw new CatalogError('Choose a time in the future.');
  if (due - now > MAX_AHEAD_DAYS * DAY) throw new CatalogError('Choose a time within 90 days.');
  if (db().prepare("SELECT COUNT(*) AS n FROM customer_messages WHERE status = 'pending'").get().n >= MAX_PENDING) {
    throw new CatalogError('Too many messages are already waiting.', 409);
  }
  const info = db().prepare('INSERT INTO customer_messages (contact_id, text, due_at) VALUES (?, ?, ?)').run(contact.id, body, due.toISOString());
  return { id: info.lastInsertRowid };
}

export function cancelScheduled(id) {
  const changed = db().prepare("UPDATE customer_messages SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(id).changes;
  if (!changed) throw new CatalogError('This message is not waiting any more.', 404);
  return { ok: true };
}

const settle = (id, status, error = '') => db().prepare('UPDATE customer_messages SET status = ?, error = ? WHERE id = ?').run(status, error, id);

// Sends at most one message each time it runs, so a queue goes out gently.
export async function sendDueCustomerMessages(now = new Date()) {
  if (accountProfile().accountType !== 'business') return null;
  const due = db().prepare("SELECT * FROM customer_messages WHERE status = 'pending' AND due_at <= ? ORDER BY due_at").all(now.toISOString());
  for (const row of due) {
    const contact = getContact(row.contact_id);
    if (!contact || contact.opted_out_at || contact.blacklisted) {
      settle(row.id, 'failed', 'unavailable');
      continue;
    }
    if (isMeta(contact.id) && !windowOpen(contact.id)) {
      settle(row.id, 'failed', 'window-closed');
      continue;
    }
    if (!adapterFor(contact.id)?.isConnected()) {
      // Waits for the channel, but not for ever: a day late is no use.
      if (now - new Date(row.due_at) > DAY) settle(row.id, 'failed', 'not-connected');
      continue;
    }
    // Marked first: a message is never sent twice.
    settle(row.id, 'sending');
    try {
      await deliver(contact, personalize(row.text, contact));
      settle(row.id, 'sent');
      return { id: row.id, status: 'sent' };
    } catch (err) {
      logger.warn({ err: err?.message || err, contactId: contact.id }, 'Scheduled message not sent');
      settle(row.id, 'failed', 'rejected');
      return { id: row.id, status: 'failed' };
    }
  }
  return null;
}
