// When the owner needs to see a request, the AI ends its reply with a hidden
// marker: [[ASK_OWNER: what the sender needs]]. This covers both an unanswered
// question and an explicit "tell/remind the owner" request. The marker never
// reaches the contact. The owner gets a notification and a note in their own
// chat, and the conversation is flagged on the dashboard.
import { getDb, getContact } from './db.js';

export const ASK_OWNER_RULE =
  'WHEN THE OWNER NEEDS TO SEE IT: if the sender explicitly asks you to tell, remind or ask the owner to do something, acknowledge the exact request ' +
  'naturally and then add the marker below so the request really reaches the owner. Also use it if answering needs something you were not told ' +
  '(a price, stock, a date, a decision, a fact about ' +
  'the owner or the business that is not written here) or you are not sure, do NOT guess or invent. Briefly say you will check ' +
  'and get back soon, in the same language and tone, then put this marker at the very end of your reply, on its own line: ' +
  '[[ASK_OWNER: <one short line saying what the sender asked>]]. Use it only for an explicit pass-along request or when you really cannot answer; ' +
  'never for greetings, small talk or anything already answered above. The marker is removed before sending.';

const MARKER = /\[\[\s*ASK[_ ]OWNER\s*:?\s*([\s\S]*?)(?:\]\]|$)/i;

// Splits a reply into what the customer sees and what the owner is asked.
export function extractAskOwner(reply) {
  const text = String(reply || '');
  const match = MARKER.exec(text);
  if (!match) return { reply: text.trim(), askOwner: null };
  const note = match[1].replace(/\]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const clean = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).replace(/\n{3,}/g, '\n\n').trim();
  return { reply: clean, askOwner: note || 'The assistant could not answer this.' };
}

const db = () => getDb();

export function flagNeedsOwner(contactId, note) {
  db().prepare("UPDATE contacts SET needs_owner_at = datetime('now'), needs_owner_note = ? WHERE id = ?").run(String(note || '').slice(0, 300), contactId);
}

export function clearNeedsOwner(contactId) {
  return db().prepare("UPDATE contacts SET needs_owner_at = NULL, needs_owner_note = '' WHERE id = ? AND needs_owner_at IS NOT NULL").run(contactId).changes > 0;
}

export function setTakenOver(contactId, on) {
  const changed = db().prepare('UPDATE contacts SET ai_paused = ? WHERE id = ?').run(on ? 1 : 0, contactId).changes > 0;
  // Taking a chat over is the answer to the question.
  if (on) clearNeedsOwner(contactId);
  return changed ? getContact(contactId) : null;
}

export const isTakenOver = (contact) => Boolean(contact?.ai_paused);

export function listHandoffs() {
  return db()
    .prepare(
      `SELECT c.id AS contactId, c.name, c.number, c.needs_owner_at AS needsOwnerAt, c.needs_owner_note AS needsOwnerNote,
              c.ai_paused AS aiPaused,
              (SELECT body FROM messages m WHERE m.contact_id = c.id AND m.direction = 'in' ORDER BY m.id DESC LIMIT 1) AS lastMessage
       FROM contacts c
       WHERE c.needs_owner_at IS NOT NULL OR c.ai_paused = 1
       ORDER BY COALESCE(c.needs_owner_at, c.last_message_at) DESC`
    )
    .all()
    .map((r) => ({ ...r, aiPaused: Boolean(r.aiPaused) }));
}

export const countNeedsOwner = () => db().prepare('SELECT COUNT(*) AS n FROM contacts WHERE needs_owner_at IS NOT NULL').get().n;

// The note sent to the owner's own chat.
export function ownerNote({ who, question, note }) {
  return `*শিউলি আপনার দৃষ্টি চাইছে*\n${who}: "${String(question || '').slice(0, 200)}"\nঅনুরোধ/প্রশ্ন: ${note}\n\nড্যাশবোর্ড থেকে উত্তর দিন, অথবা চ্যাটটা নিজে নিয়ে নিন (Take over).`;
}
