// Broadcasts: one message (an offer, a notice) sent to many contacts, one by
// one with a human pause between them, at most broadcastDailyLimit a day, so
// the number does not look like spam. Every message ends with how to stop
// them; a contact who replies STOP never gets another broadcast (START undoes
// it). Progress is saved, so a restart carries on where it stopped.
import logger from './logger.js';
import config from './config.js';
import { getDb, getSetting, setSetting, getContact, logMessage } from './db.js';
import { getPlatform } from './platforms/registry.js';
import { platformOf, platformSql } from './platforms/ids.js';

let ioRef = null;
export function setBroadcastIo(io) {
  ioRef = io;
}
const emit = (payload = {}) => ioRef?.emit('broadcast:updated', payload);

// Overridable so tests do not wait.
const timing = {
  gap: () => 8000 + Math.random() * 12000,
  retryMs: 60_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};
export function setBroadcastTiming(overrides) {
  Object.assign(timing, overrides);
}

const db = () => getDb();
export const MAX_TEXT = 1000;
export const PLATFORMS = ['all', 'whatsapp', 'telegram', 'messenger', 'instagram'];
// Meta lets a Page message someone only within 24 hours of their last message;
// an hour is kept in hand so a slow queue never runs past it.
export const META_WINDOW_HOURS = 23;
const isMeta = (platform) => platform === 'messenger' || platform === 'instagram';
const wroteRecently = (column) =>
  `EXISTS (SELECT 1 FROM messages m WHERE m.contact_id = ${column} AND m.direction = 'in' AND m.created_at >= datetime('now', '-${META_WINDOW_HOURS} hours'))`;
export const windowOpen = (contactId) => Boolean(db().prepare(`SELECT ${wroteRecently('?')} AS open`).get(contactId).open);

// ── Settings ────────────────────────────────────────────────────────────

export function broadcastSettings() {
  const d = config.defaults;
  return {
    dailyLimit: Number(getSetting('broadcastDailyLimit', d.broadcastDailyLimit)) || d.broadcastDailyLimit,
    footer: String(getSetting('broadcastFooter', d.broadcastFooter) ?? '')
  };
}

export function saveBroadcastSettings({ dailyLimit, footer }) {
  if (dailyLimit !== undefined) {
    const n = Number(dailyLimit);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: 'Daily limit must be a whole number from 1 to 1000.' };
    setSetting('broadcastDailyLimit', n);
  }
  if (footer !== undefined) {
    const text = String(footer).trim();
    if (text.length > 200) return { error: 'The stop line must be 200 characters or fewer.' };
    if (text && !/stop|স্টপ/i.test(text)) return { error: 'The stop line must tell people they can reply STOP.' };
    setSetting('broadcastFooter', text || config.defaults.broadcastFooter);
  }
  return { settings: broadcastSettings() };
}

// ── Who gets it ─────────────────────────────────────────────────────────

// Messenger and Instagram contacts are included only while Meta's window is open.
const META_SQL = `(${platformSql('c.id', 'messenger')} OR ${platformSql('c.id', 'instagram')})`;
const platformWhere = (platform) => {
  if (platform === 'all') return `AND (NOT ${META_SQL} OR ${wroteRecently('c.id')})`;
  return `AND ${platformSql('c.id', platform)}${isMeta(platform) ? ` AND ${wroteRecently('c.id')}` : ''}`;
};

// People only: no groups, no blocked or unsubscribed contacts. One person known
// by two WhatsApp ids (phone and LID) gets one message.
export function audience({ platform = 'all', days = 0 } = {}) {
  const since = Number(days) > 0 ? `AND c.last_message_at >= datetime('now', '-${Math.min(3650, Math.floor(Number(days)))} days')` : '';
  const rows = db()
    .prepare(
      `SELECT c.id, c.name, c.number, c.last_message_at FROM contacts c
       WHERE c.is_group = 0 AND c.blacklisted = 0 AND c.opted_out_at IS NULL
       AND c.id NOT LIKE 'web:%' AND c.id NOT LIKE '%@broadcast' AND c.id NOT LIKE '%@newsletter' AND c.id NOT LIKE 'status@%'
       ${platformWhere(platform)} ${since}
       ORDER BY c.last_message_at DESC NULLS LAST`
    )
    .all();
  const seen = new Set();
  return rows.filter((c) => {
    const key = platformOf(c.id) !== 'whatsapp' ? c.id : c.number ? `wa:${c.number}` : c.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function audienceCounts(days = 0) {
  return {
    all: audience({ platform: 'all', days }).length,
    whatsapp: audience({ platform: 'whatsapp', days }).length,
    telegram: audience({ platform: 'telegram', days }).length,
    messenger: audience({ platform: 'messenger', days }).length,
    instagram: audience({ platform: 'instagram', days }).length,
    optedOut: db().prepare('SELECT COUNT(*) AS n FROM contacts WHERE opted_out_at IS NOT NULL').get().n
  };
}

export function sentInLastDay() {
  return db().prepare("SELECT COUNT(*) AS n FROM broadcast_recipients WHERE status = 'sent' AND sent_at >= datetime('now', '-24 hours')").get().n;
}

// ── Broadcasts ──────────────────────────────────────────────────────────

function broadcastRow(row) {
  if (!row) return null;
  const counts = Object.fromEntries(
    db()
      .prepare('SELECT status, COUNT(*) AS n FROM broadcast_recipients WHERE broadcast_id = ? GROUP BY status')
      .all(row.id)
      .map((r) => [r.status, r.n])
  );
  return {
    id: row.id,
    text: row.text,
    platform: row.platform,
    status: row.status,
    note: row.note,
    total: row.total,
    sent: counts.sent || 0,
    failed: counts.failed || 0,
    skipped: counts.skipped || 0,
    pending: counts.pending || 0,
    createdAt: row.created_at,
    finishedAt: row.finished_at
  };
}

export function listBroadcasts(limit = 30) {
  return db().prepare('SELECT * FROM broadcasts ORDER BY id DESC LIMIT ?').all(limit).map(broadcastRow);
}

export function getBroadcast(id) {
  const row = db().prepare('SELECT * FROM broadcasts WHERE id = ?').get(id);
  if (!row) return null;
  const recipients = db()
    .prepare(
      `SELECT r.contact_id AS contactId, r.status, r.error, r.sent_at AS sentAt, c.name, c.number
       FROM broadcast_recipients r LEFT JOIN contacts c ON c.id = r.contact_id
       WHERE r.broadcast_id = ? ORDER BY r.rowid`
    )
    .all(id);
  return { ...broadcastRow(row), recipients };
}

export function createBroadcast({ text, platform = 'all', days = 0 }) {
  const body = String(text || '').trim();
  if (!body) return { error: 'Write the message first.' };
  if (body.length > MAX_TEXT) return { error: `The message must be ${MAX_TEXT} characters or fewer.` };
  if (!PLATFORMS.includes(platform)) return { error: 'Choose where to send it.' };
  if (db().prepare("SELECT 1 FROM broadcasts WHERE status IN ('sending', 'waiting')").get()) {
    return { error: 'A broadcast is still going out. Wait for it to finish or stop it first.' };
  }
  const people = audience({ platform, days });
  if (!people.length) return { error: 'Nobody to send to: no contacts match.' };

  const d = db();
  const id = d.transaction(() => {
    const info = d.prepare('INSERT INTO broadcasts (text, platform, total) VALUES (?, ?, ?)').run(body, platform, people.length);
    const add = d.prepare('INSERT INTO broadcast_recipients (broadcast_id, contact_id) VALUES (?, ?)');
    // Messenger and Instagram go first, before their window closes.
    const urgent = (c) => (isMeta(platformOf(c.id)) ? 0 : 1);
    for (const c of [...people].sort((a, b) => urgent(a) - urgent(b))) add.run(info.lastInsertRowid, c.id);
    return info.lastInsertRowid;
  })();
  logger.info({ broadcastId: id, recipients: people.length, platform }, 'Broadcast created');
  emit({ id });
  runBroadcasts();
  return { broadcast: broadcastRow(d.prepare('SELECT * FROM broadcasts WHERE id = ?').get(id)) };
}

export function cancelBroadcast(id) {
  const d = db();
  const changed = d
    .prepare("UPDATE broadcasts SET status = 'cancelled', finished_at = datetime('now') WHERE id = ? AND status IN ('sending', 'waiting')")
    .run(id).changes;
  if (!changed) return { error: 'This broadcast is not going out any more.' };
  d.prepare("UPDATE broadcast_recipients SET status = 'skipped', error = 'cancelled' WHERE broadcast_id = ? AND status = 'pending'").run(id);
  emit({ id });
  return { broadcast: broadcastRow(d.prepare('SELECT * FROM broadcasts WHERE id = ?').get(id)) };
}

// "Hi {name}, …" uses each contact's name, or drops it.
export function personalize(text, contact) {
  const name = String(contact?.name || '').trim();
  return String(text)
    .replace(/\{\s*name\s*\}/gi, name)
    .replace(/[ \t]+([,!?।.])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function messageFor(text, contact, footer = broadcastSettings().footer) {
  const body = personalize(text, contact);
  return footer ? `${body}\n\n${footer}` : body;
}

// ── Sending ─────────────────────────────────────────────────────────────

let running = false;
const setStatus = (id, status, note = '') => db().prepare('UPDATE broadcasts SET status = ?, note = ? WHERE id = ?').run(status, note, id);
const mark = (id, contactId, status, error = null) =>
  db()
    .prepare("UPDATE broadcast_recipients SET status = ?, error = ?, sent_at = CASE WHEN ? = 'sent' THEN datetime('now') ELSE sent_at END WHERE broadcast_id = ? AND contact_id = ?")
    .run(status, error, status, id, contactId);

// One loop for the whole process; calling it again while it runs does nothing.
export async function runBroadcasts() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const b = db().prepare("SELECT * FROM broadcasts WHERE status IN ('sending', 'waiting') ORDER BY id LIMIT 1").get();
      if (!b) break;
      const next = db()
        .prepare("SELECT contact_id FROM broadcast_recipients WHERE broadcast_id = ? AND status = 'pending' ORDER BY rowid LIMIT 1")
        .get(b.id);
      if (!next) {
        db().prepare("UPDATE broadcasts SET status = 'done', note = '', finished_at = datetime('now') WHERE id = ?").run(b.id);
        logger.info({ broadcastId: b.id }, 'Broadcast finished');
        emit({ id: b.id });
        continue;
      }

      const { dailyLimit } = broadcastSettings();
      if (sentInLastDay() >= dailyLimit) {
        if (b.note !== 'daily-limit') {
          setStatus(b.id, 'waiting', 'daily-limit');
          emit({ id: b.id });
        }
        await timing.sleep(timing.retryMs * 10);
        continue;
      }

      const contact = getContact(next.contact_id);
      if (!contact || contact.opted_out_at || contact.blacklisted) {
        mark(b.id, next.contact_id, 'skipped', contact?.opted_out_at ? 'opted-out' : 'unavailable');
        continue;
      }

      if (isMeta(platformOf(contact.id)) && !windowOpen(contact.id)) {
        mark(b.id, contact.id, 'skipped', 'window-closed');
        continue;
      }

      const adapter = getPlatform(platformOf(contact.id));
      if (!adapter?.isConnected()) {
        if (b.note !== 'not-connected') {
          setStatus(b.id, 'waiting', 'not-connected');
          emit({ id: b.id });
        }
        await timing.sleep(timing.retryMs);
        continue;
      }
      if (b.status !== 'sending') setStatus(b.id, 'sending', '');

      const text = messageFor(b.text, contact);
      try {
        await adapter.sendAsOwner(contact.id, text);
        mark(b.id, contact.id, 'sent');
        logMessage({ contactId: contact.id, contactName: contact.name, direction: 'out', body: text, status: 'broadcast' });
      } catch (err) {
        mark(b.id, contact.id, 'failed', String(err?.message || err).slice(0, 200));
        logger.warn({ err: err?.message || err, broadcastId: b.id }, 'Broadcast message not sent');
      }
      emit({ id: b.id });
      await timing.sleep(timing.gap());
    }
  } catch (err) {
    logger.error({ err: err?.message || err }, 'Broadcast loop stopped');
  } finally {
    running = false;
  }
}

// ── STOP / START ────────────────────────────────────────────────────────

const STOP_WORDS = new Set(['stop', 'unsubscribe', 'stop koro', 'stop korun', 'bondho', 'bondho koro', 'bondho korun', 'বন্ধ', 'বন্ধ করো', 'বন্ধ করুন', 'স্টপ', 'আর পাঠাবেন না', 'ar pathaben na']);
const START_WORDS = new Set(['start', 'subscribe', 'chalu', 'chalu koro', 'চালু', 'চালু করো', 'চালু করুন', 'স্টার্ট']);
const normal = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const isStopWord = (text) => STOP_WORDS.has(normal(text));
export const isStartWord = (text) => START_WORDS.has(normal(text));

export function setOptOut(contactId, optedOut) {
  const changed = db()
    .prepare(`UPDATE contacts SET opted_out_at = ${optedOut ? "COALESCE(opted_out_at, datetime('now'))" : 'NULL'} WHERE id = ?`)
    .run(contactId).changes;
  return changed ? getContact(contactId) : null;
}

export function listOptedOut() {
  return db()
    .prepare('SELECT id AS contactId, name, number, opted_out_at AS optedOutAt FROM contacts WHERE opted_out_at IS NOT NULL ORDER BY opted_out_at DESC')
    .all();
}

const gotBroadcast = (contactId) =>
  Boolean(db().prepare("SELECT 1 FROM broadcast_recipients WHERE contact_id = ? AND status = 'sent' LIMIT 1").get(contactId));

const CONFIRM = {
  stop: 'ঠিক আছে, আপনাকে আর অফার/নোটিশ মেসেজ পাঠানো হবে না। আবার পেতে চাইলে START লিখুন।',
  start: 'আবার চালু হলো, এখন থেকে অফার/নোটিশ মেসেজ পাবেন। বন্ধ করতে STOP লিখুন।'
};

// Handles STOP / START from someone who got a broadcast. Returns true when the
// message was exactly that, so no AI reply follows.
export async function handleBroadcastReply({ chatId, contact, body }) {
  const stop = isStopWord(body);
  const start = !stop && isStartWord(body);
  if (!stop && !start) return false;
  if (stop && (contact?.opted_out_at || !gotBroadcast(chatId))) return false;
  if (start && !contact?.opted_out_at) return false;

  setOptOut(chatId, stop);
  logger.info({ chatId, optedOut: stop }, stop ? 'Contact unsubscribed from broadcasts' : 'Contact subscribed to broadcasts again');
  emit({ optOut: chatId });
  const adapter = getPlatform(platformOf(chatId));
  const reply = CONFIRM[stop ? 'stop' : 'start'];
  try {
    if (adapter?.isConnected()) {
      await adapter.sendAsOwner(chatId, reply);
      logMessage({ contactId: chatId, contactName: contact?.name, direction: 'out', body: reply, status: 'broadcast' });
    }
  } catch (err) {
    logger.warn({ err: err?.message || err, chatId }, 'Could not confirm the broadcast choice');
  }
  return true;
}

