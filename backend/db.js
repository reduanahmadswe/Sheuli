import fs from 'node:fs';
import { KB_SECTIONS, MAX_SECTION, MAX_PERSONA, sectionsFor } from './knowledgeBase.js';
import Database from 'better-sqlite3';
import config from './config.js';
import { accountProfile } from './account.js';
import { resolveModel } from './models.js';
import logger from './logger.js';
import { platformSql } from './platforms/ids.js';
import { getZonedDateKey, getZonedDayBoundsUtc, toSqliteUtc } from './schedule.js';

fs.mkdirSync(config.dataDir, { recursive: true });

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    name TEXT,
    number TEXT,
    is_group INTEGER NOT NULL DEFAULT 0,
    group_enabled INTEGER NOT NULL DEFAULT 0,
    group_mention_only INTEGER NOT NULL DEFAULT 1,
    blacklisted INTEGER NOT NULL DEFAULT 0,
    whitelisted INTEGER NOT NULL DEFAULT 0,
    message_count INTEGER NOT NULL DEFAULT 0,
    last_message_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    contact_name TEXT,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    body TEXT,
    status TEXT NOT NULL DEFAULT 'received',
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS processed_messages (
    message_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS daily_costs (
    date TEXT PRIMARY KEY,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    estimated_cost REAL NOT NULL DEFAULT 0,
    limit_alert_sent INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    content TEXT NOT NULL,
    message_count INTEGER NOT NULL DEFAULT 0,
    replied_count INTEGER NOT NULL DEFAULT 0,
    contact_count INTEGER NOT NULL DEFAULT 0,
    trigger TEXT NOT NULL DEFAULT 'scheduled',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    fact TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL UNIQUE,
    contact_name TEXT,
    incoming TEXT NOT NULL,
    reply TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    contact_name TEXT,
    text TEXT NOT NULL,
    due_at TEXT NOT NULL,
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (contact_id, due_at)
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '/',
    tag TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- The user's own Telegram bot (one per account). The token is encrypted
  -- (secrets.js) and never leaves the server.
  CREATE TABLE IF NOT EXISTS telegram_account (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    bot_id TEXT NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    token TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    update_offset INTEGER NOT NULL DEFAULT 0,
    owner_chat_id TEXT,
    owner_name TEXT NOT NULL DEFAULT '',
    link_code TEXT,
    link_expires INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    connected_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Business accounts: the product list (replaced on every upload or sync),
  -- orders taken in chats, and orders still being filled in.
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price REAL,
    price_text TEXT NOT NULL DEFAULT '',
    stock_text TEXT NOT NULL DEFAULT '',
    in_stock INTEGER,
    quantity INTEGER,
    description TEXT NOT NULL DEFAULT '',
    sku TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    contact_name TEXT NOT NULL DEFAULT '',
    items TEXT NOT NULL,
    total REAL,
    fields TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'new',
    sheet_status TEXT NOT NULL DEFAULT '',
    sheet_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_drafts (
    contact_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Business email (Gmail): what arrived since connecting, and what was done
  -- with it; and the owner's rules per sender or domain.
  CREATE TABLE IF NOT EXISTS email_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL DEFAULT '',
    from_email TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    message_id TEXT NOT NULL DEFAULT '',
    refs TEXT NOT NULL DEFAULT '',
    reply TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS email_rules (
    pattern TEXT PRIMARY KEY,
    action TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_email_received ON email_messages(received_at);
  CREATE INDEX IF NOT EXISTS idx_orders_contact ON orders(contact_id);
  CREATE INDEX IF NOT EXISTS idx_contact_memory ON contact_memory(contact_id);
  CREATE INDEX IF NOT EXISTS idx_messages_contact ON messages(contact_id);
  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);

  CREATE TABLE IF NOT EXISTS customer_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    text TEXT NOT NULL,
    due_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS followups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'checking',
    text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_customer_messages_due ON customer_messages(status, due_at);
  CREATE INDEX IF NOT EXISTS idx_followups_contact ON followups(contact_id, created_at);

  CREATE TABLE IF NOT EXISTS comment_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    comment_id TEXT NOT NULL,
    post_id TEXT NOT NULL DEFAULT '',
    sender_id TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    reply TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_comment_log ON comment_log(action, created_at);

  CREATE TABLE IF NOT EXISTS broadcasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'all',
    status TEXT NOT NULL DEFAULT 'sending',
    note TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS broadcast_recipients (
    broadcast_id INTEGER NOT NULL,
    contact_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    sent_at TEXT,
    PRIMARY KEY (broadcast_id, contact_id)
  );
  CREATE INDEX IF NOT EXISTS idx_broadcast_sent ON broadcast_recipients(status, sent_at);
  CREATE INDEX IF NOT EXISTS idx_broadcast_contact ON broadcast_recipients(contact_id);

  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL DEFAULT '',
    contact_id TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL,
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS knowledge_base (
    section TEXT PRIMARY KEY,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS widget_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    widget_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    domains TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#6366f1',
    greeting TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// ── Lightweight column migrations (SQLite has no "ADD COLUMN IF NOT EXISTS") ──

function ensureColumn(table, column, definition) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!existing.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('contacts', 'intro_sent', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('contacts', 'group_enabled', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('contacts', 'group_mention_only', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('contacts', 'memory_cleared_at', 'TEXT');
ensureColumn('contacts', 'last_read_at', 'TEXT');
ensureColumn('contacts', 'owner_replied_at', 'TEXT');
ensureColumn('contacts', 'relationship', "TEXT NOT NULL DEFAULT ''");
ensureColumn('contacts', 'note', "TEXT NOT NULL DEFAULT ''");
ensureColumn('contacts', 'memory_seen_id', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('messages', 'is_voice', 'INTEGER NOT NULL DEFAULT 0');
// The AI could not answer this chat and asked the owner (handoff.js).
ensureColumn('contacts', 'needs_owner_at', 'TEXT');
ensureColumn('contacts', 'needs_owner_note', "TEXT NOT NULL DEFAULT ''");
// The owner took this chat over: the AI stays quiet until handed back.
ensureColumn('contacts', 'ai_paused', 'INTEGER NOT NULL DEFAULT 0');
// Said STOP to broadcasts (broadcast.js).
ensureColumn('contacts', 'opted_out_at', 'TEXT');
ensureColumn('messages', 'voice_transcript', 'TEXT');
// The file sent with a message (media.js), if any.
ensureColumn('messages', 'media', "TEXT NOT NULL DEFAULT ''");
// The order ID customers see (the business chooses its prefix and start).
ensureColumn('orders', 'number', "TEXT NOT NULL DEFAULT ''");
ensureColumn('orders', 'seq', 'INTEGER');
// The delivery charge included in the total, when the business has set one.
ensureColumn('orders', 'delivery', 'REAL');
// The courier and tracking number the owner adds when an order is shipped.
ensureColumn('orders', 'courier', "TEXT NOT NULL DEFAULT ''");
ensureColumn('orders', 'tracking', "TEXT NOT NULL DEFAULT ''");
// Products added by hand survive imports; the rest of their form is JSON.
ensureColumn('products', 'manual', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('products', 'extra', "TEXT NOT NULL DEFAULT '{}'");

export function getDb() {
  return db;
}

// Run once: a business account that was already using shared information, set
// answers and welcome texts keeps them now that the two kinds are kept apart.
// Writing samples and personal instructions stay with the personal account.
const KEPT_BY_BUSINESS = ['knowledge', 'customRules', 'welcomeMessage', 'holdingMessage', 'telegramWelcome'];
export function adoptEarlierProfile(profile = accountProfile()) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'profileSplit'").get()) return 0;
  db.prepare("INSERT INTO settings (key, value) VALUES ('profileSplit', '1')").run();
  if (profile.accountType !== 'business' || profile.since) return 0;
  let kept = 0;
  const copy = db.prepare("INSERT OR IGNORE INTO settings (key, value) SELECT 'biz.' || key, value FROM settings WHERE key = ?");
  for (const key of KEPT_BY_BUSINESS) kept += copy.run(key).changes;
  return kept;
}
adoptEarlierProfile();

// One-time upgrade: earlier versions hard-coded rateLimitPerHour's default at
// 3, which got persisted into the settings table on installs that never
// touched it. The new default is 10 — but config.defaults only applies when
// no row exists, so an existing "3" row would otherwise silently stick around
// forever. If the stored value is still exactly that old default (i.e. the
// owner never deliberately chose 3), bump it to the new default. A
// deliberately-chosen value (including a deliberately-chosen 3) is never touched.
const LEGACY_RATE_LIMIT_PER_HOUR = '3';

{
  const storedRateLimit = db.prepare('SELECT value FROM settings WHERE key = ?').get('rateLimitPerHour');
  if (storedRateLimit && storedRateLimit.value === LEGACY_RATE_LIMIT_PER_HOUR) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      'rateLimitPerHour',
      String(config.defaults.rateLimitPerHour)
    );
  }
}

// FIX 4: on a brand-new database (e.g. a fresh Railway Volume with nothing on
// it yet), the settings table starts completely empty. getSetting()'s
// fallback already makes the app behave correctly either way, but that makes
// it genuinely hard to tell, from the outside, "is Sheuli using the default
// because nothing's been set, or did something just reset my config?". So on
// first run, explicitly persist (not just fall back to) the settings that
// most determine whether Sheuli does anything at all, and log exactly what
// got seeded — nothing is seeded silently.
{
  const FIRST_RUN_DEFAULTS = {
    autoReplyEnabled: config.defaults.autoReplyEnabled,
    mode: config.defaults.mode,
    rateLimitPerHour: config.defaults.rateLimitPerHour,
    costLimitDaily: config.defaults.costLimitDaily,
    dailySummaryTime: config.defaults.dailySummaryTime
  };

  const seeded = {};
  for (const [key, value] of Object.entries(FIRST_RUN_DEFAULTS)) {
    const existing = db.prepare('SELECT 1 FROM settings WHERE key = ?').get(key);
    if (!existing) {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(
        key,
        typeof value === 'string' ? value : JSON.stringify(value)
      );
      seeded[key] = value;
    }
  }

  if (Object.keys(seeded).length > 0) {
    logger.info({ seeded }, 'Fresh database detected — seeded first-run default settings');
  }
}

// ── Settings ────────────────────────────────────────────────────────────

const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSettingStmt = db.prepare(
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

// What the owner writes about themselves is never reused for the business, and
// the other way round: a business account keeps its own copy of these.
export const PROFILE_SETTINGS = ['knowledge', 'customInstructions', 'customRules', 'styleSamples', 'welcomeMessage', 'welcomeMedia', 'holdingMessage', 'telegramWelcome'];
const isBusiness = () => accountProfile().accountType === 'business';
const scoped = (key) => (PROFILE_SETTINGS.includes(key) && isBusiness() ? `biz.${key}` : key);

export function getSetting(key, fallback = null) {
  const row = getSettingStmt.get(scoped(key));
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export function setSetting(key, value) {
  setSettingStmt.run(scoped(key), typeof value === 'string' ? value : JSON.stringify(value));
  return value;
}

// Names are free text that ends up in prompts and messages: one line, short.
export function cleanName(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function getName(key) {
  return cleanName(getSettingStmt.get(key)?.value);
}

function hasChats() {
  return Boolean(db.prepare('SELECT 1 FROM messages LIMIT 1').get() || db.prepare('SELECT 1 FROM contacts LIMIT 1').get());
}

export function getAllSettings() {
  // A timed mode simply stops applying once its end time has passed.
  const modeUntil = getSettingStmt.get('modeUntil')?.value || '';
  const modeExpired = modeUntil !== '' && Date.parse(modeUntil) <= Date.now();
  const d = config.defaults;
  // Legacy fallback: earlier versions stored a plain `scheduleEnabled` boolean.
  // If a `mode` key hasn't been explicitly saved yet, honor that old value once
  // so upgrading doesn't silently switch someone from schedule back to manual.
  const legacyScheduleEnabled = getSetting('scheduleEnabled', false);
  const defaultMode = legacyScheduleEnabled ? 'schedule' : d.mode;

  return {
    autoReplyEnabled: getSetting('autoReplyEnabled', d.autoReplyEnabled),
    mode: getSetting('mode', defaultMode),
    activeMode: modeExpired ? 'normal' : getSetting('activeMode', 'normal'),
    modeUntil: modeExpired ? '' : modeUntil,
    voiceReplyMode: getSetting('voiceReplyMode', 'auto'),
    ttsVoice: getSetting('ttsVoice', 'nova'),
    scheduleStart: getSetting('scheduleStart', d.scheduleStart),
    scheduleEnd: getSetting('scheduleEnd', d.scheduleEnd),
    scheduleDays: getSetting('scheduleDays', d.scheduleDays),
    // Timezone always comes from the server's TIMEZONE env var, never a stored
    // setting — the VPS may run in a different zone than the schedule expects.
    timezone: config.timezone,
    assistantName: getName('assistantName') || d.assistantName,
    ownerName: getName('ownerName'),
    // What replies actually call the owner: the saved name, else the linked account's.
    effectiveOwnerName: getName('ownerName') || getName('accountName') || 'the owner',
    rateLimitPerHour: getSetting('rateLimitPerHour', d.rateLimitPerHour),
    ownerPauseMinutes: getSetting('ownerPauseMinutes', d.ownerPauseMinutes),
    // A model stored before the allowed list existed (or written any other
    // way) is ignored, so it can never be called.
    model: resolveModel(getSetting('model', d.model)),
    costLimitDaily: getSetting('costLimitDaily', d.costLimitDaily),
    dailySummaryEnabled: getSetting('dailySummaryEnabled', d.dailySummaryEnabled),
    dailySummaryTime: getSetting('dailySummaryTime', d.dailySummaryTime),
    dailySummarySkipIfEmpty: getSetting('dailySummarySkipIfEmpty', d.dailySummarySkipIfEmpty),
    lastSummaryAt: getSetting('lastSummaryAt', null),
    religion: getSetting('religion', d.religion),
    customRules: getSetting('customRules', d.customRules),
    customInstructions: getSetting('customInstructions', d.customInstructions),
    emojiEnabled: getSetting('emojiEnabled', d.emojiEnabled),
    styleSamples: getSetting('styleSamples', d.styleSamples),
    quietEndings: getSetting('quietEndings', d.quietEndings),
    memoryEnabled: getSetting('memoryEnabled', d.memoryEnabled),
    draftMode: getSetting('draftMode', d.draftMode),
    whatsappGroupsEnabled: getSetting('whatsappGroupsEnabled', d.whatsappGroupsEnabled),
    remindersEnabled: getSetting('remindersEnabled', d.remindersEnabled),
    // Stored as text, but a value like "100" would be read back as a number.
    knowledge: String(getSetting('knowledge', d.knowledge)),
    uiLanguage: getSetting('uiLanguage', 'en'),
    welcomeMessage: String(getSetting('welcomeMessage', '')),
    welcomeMedia: getSetting('welcomeMedia', null) || null,
    imageMatching: getSetting('imageMatching', 'balanced'),
    holdingMessage: String(getSetting('holdingMessage', '')),
    mergeWindowSeconds: Number(getSetting('mergeWindowSeconds', 0)) || 0,
    modePriority: getSetting('modePriority', d.modePriority),
    scheduleModeId: getSetting('scheduleModeId', d.scheduleModeId),
    calendarPrivacy: getSetting('calendarPrivacy', d.calendarPrivacy),
    calendarShareTitle: getSetting('calendarShareTitle', d.calendarShareTitle),
    calendarShareLocation: getSetting('calendarShareLocation', d.calendarShareLocation),
    calendarListIds: getSetting('calendarListIds', []),
    // Accounts that already have chats are past the first-run steps.
    telegramWelcomeEnabled: getSetting('telegramWelcomeEnabled', d.telegramWelcomeEnabled),
    telegramWelcome: String(getSetting('telegramWelcome', d.telegramWelcome)),
    telegramWhitelistOnly: getSetting('telegramWhitelistOnly', d.telegramWhitelistOnly),
    askOwnerEnabled: getSetting('askOwnerEnabled', d.askOwnerEnabled),
    ownerChatEnabled: getSetting('ownerChatEnabled', d.ownerChatEnabled),
    onboardingDone: getSetting('onboardingDone', hasChats())
  };
}

// Choosing a mode restarts its timer; 0 minutes means no end time.
export function setModeTimer(mode, minutes = 0) {
  const timed = minutes > 0 && mode !== 'normal';
  setSetting('modeUntil', timed ? new Date(Date.now() + minutes * 60000).toISOString() : '');
}

// ── Contacts ────────────────────────────────────────────────────────────

export function isRawId(str) {
  if (!str) return true;
  const s = String(str).trim();
  if (s.includes('@c.us') || s.includes('@lid') || s.includes('@g.us') || s.includes('@newsletter')) return true;
  if (/^tg:-?\d+$/.test(s) || /^(fb|ig):\d+:\d+$/.test(s) || /^web:[\w-]+:[\w-]+$/.test(s)) return true;
  if (/^\d{10,}$/.test(s)) return true;
  return false;
}

const upsertContactStmt = db.prepare(`
  INSERT INTO contacts (id, name, number, is_group)
  VALUES (@id, @name, @number, @isGroup)
  ON CONFLICT(id) DO UPDATE SET
    name = CASE WHEN excluded.name IS NOT NULL THEN excluded.name ELSE contacts.name END,
    number = COALESCE(excluded.number, contacts.number),
    is_group = MAX(contacts.is_group, excluded.is_group)
`);

const touchContactStmt = db.prepare(`
  UPDATE contacts
  SET message_count = message_count + 1, last_message_at = datetime('now')
  WHERE id = ?
`);

const getContactStmt = db.prepare('SELECT * FROM contacts WHERE id = ?');

export function upsertContact({ id, name, number, isGroup = false }) {
  const cleanName = name && !isRawId(name) ? name.trim() : null;
  const cleanNumber = number ? String(number).replace('@c.us', '').replace('@lid', '').replace('@g.us', '').trim() : null;
  const flagGroup = isGroup || Boolean(id && (id.endsWith('@g.us') || id.endsWith('@newsletter') || (id.length > 17 && /^\d+$/.test(id))));

  upsertContactStmt.run({
    id,
    name: cleanName,
    number: cleanNumber,
    isGroup: flagGroup ? 1 : 0
  });
  return getContactStmt.get(id);
}

export function cleanInvalidContactNames() {
  const contacts = db.prepare('SELECT id, name, number FROM contacts').all();
  const updateStmt = db.prepare('UPDATE contacts SET name = ? WHERE id = ?');
  const groupStmt = db.prepare('UPDATE contacts SET is_group = 1 WHERE id = ?');

  for (const c of contacts) {
    if (c.id && (c.id.endsWith('@g.us') || c.id.endsWith('@newsletter') || (c.id.length > 17 && /^\d+$/.test(c.id)))) {
      groupStmt.run(c.id);
    }
    if (c.name && isRawId(c.name)) {
      updateStmt.run(null, c.id);
    }
  }
}

// Run DB cleanup on load
try {
  cleanInvalidContactNames();
} catch (err) {
  // Ignore cleanup errors on startup
}

export function touchContact(id) {
  touchContactStmt.run(id);
}

export function getContact(id) {
  return getContactStmt.get(id);
}

export function listContacts(search = '') {
  if (search) {
    return db
      .prepare(
        `SELECT * FROM contacts
         WHERE name LIKE ? OR number LIKE ?
         ORDER BY last_message_at DESC NULLS LAST`
      )
      .all(`%${search}%`, `%${search}%`);
  }
  return db.prepare('SELECT * FROM contacts ORDER BY last_message_at DESC NULLS LAST').all();
}

export function setContactFlag(id, field, value) {
  if (!['blacklisted', 'whitelisted', 'group_enabled', 'group_mention_only'].includes(field)) {
    throw new Error(`Invalid contact flag: ${field}`);
  }
  db.prepare(`UPDATE contacts SET ${field} = ? WHERE id = ?`).run(value ? 1 : 0, id);
  return getContactStmt.get(id);
}

export function setIntroSent(id, value) {
  db.prepare('UPDATE contacts SET intro_sent = ? WHERE id = ?').run(value ? 1 : 0, id);
}

export function clearContactMemory(id) {
  db.prepare('DELETE FROM contact_memory WHERE contact_id = ?').run(id);
  db.prepare('DELETE FROM drafts WHERE contact_id = ?').run(id);
  db.prepare(
    `UPDATE contacts SET memory_cleared_at = datetime('now'), intro_sent = 0,
     memory_seen_id = COALESCE((SELECT MAX(id) FROM messages WHERE contact_id = @id), 0) WHERE id = @id`
  ).run({ id });
  return getContactStmt.get(id);
}

export function setContactProfile(id, { relationship, note }) {
  if (relationship !== undefined) db.prepare('UPDATE contacts SET relationship = ? WHERE id = ?').run(relationship, id);
  if (note !== undefined) db.prepare('UPDATE contacts SET note = ? WHERE id = ?').run(note, id);
  return getContactStmt.get(id);
}

export function listFacts(contactId) {
  return db.prepare('SELECT id, fact, created_at FROM contact_memory WHERE contact_id = ? ORDER BY id').all(contactId);
}

// Keeps the newest `keep` notes.
export function addFacts(contactId, facts, keep = 10) {
  const insert = db.prepare('INSERT INTO contact_memory (contact_id, fact) VALUES (?, ?)');
  db.transaction(() => {
    for (const fact of facts) insert.run(contactId, fact);
    db.prepare(
      `DELETE FROM contact_memory WHERE contact_id = @contactId AND id NOT IN
       (SELECT id FROM contact_memory WHERE contact_id = @contactId ORDER BY id DESC LIMIT @keep)`
    ).run({ contactId, keep });
  })();
}

export function deleteFact(contactId, factId) {
  return db.prepare('DELETE FROM contact_memory WHERE id = ? AND contact_id = ?').run(factId, contactId).changes > 0;
}

// Conversation not yet looked at for notes, oldest first.
export function getMessagesToRemember(contactId, limit = 30) {
  const seen = getContactStmt.get(contactId)?.memory_seen_id || 0;
  // Notes for a business are never taken from the personal account's chats.
  const since = accountProfile().since || '';
  return db
    .prepare(
      `SELECT id, direction, body FROM messages
       WHERE contact_id = ? AND id > ? AND created_at > ? AND body != '' AND status IN ('received', 'replied', 'owner', 'broadcast')
       ORDER BY id DESC LIMIT ?`
    )
    .all(contactId, seen, since, limit)
    .reverse();
}

export function setMemorySeen(contactId, messageId) {
  db.prepare('UPDATE contacts SET memory_seen_id = ? WHERE id = ?').run(messageId, contactId);
}

export function markOwnerReplied(id) {
  db.prepare("UPDATE contacts SET owner_replied_at = datetime('now') WHERE id = ?").run(id);
}

export function markContactRead(id) {
  db.prepare("UPDATE contacts SET last_read_at = datetime('now') WHERE id = ?").run(id);
}

// Wipes one channel's chats and memory, e.g. when its account is switched. The
// other channel's history stays.
export function clearChatHistory(platform) {
  // Other channels' ids carry a prefix (platforms/ids.js); everything else is WhatsApp.
  db.transaction(() => {
    for (const [table, column] of [
      ['messages', 'contact_id'],
      ['contacts', 'id'],
      ['processed_messages', 'message_id'],
      ['contact_memory', 'contact_id'],
      ['drafts', 'contact_id'],
      ['reminders', 'contact_id'],
      ['order_drafts', 'contact_id']
    ]) {
      db.prepare(`DELETE FROM ${table} WHERE ${platformSql(column, platform)}`).run();
    }
  })();
  logger.info({ platform }, 'Wiped chat history and conversation memory');
}

const HOURS_24_MS = 24 * 60 * 60 * 1000;

export function isIntroDue(contact) {
  if (!contact) return true;
  if (!contact.intro_sent) return true;
  if (!contact.last_message_at) return false;
  const lastMessageMs = Date.parse(`${contact.last_message_at.replace(' ', 'T')}Z`);
  if (Number.isNaN(lastMessageMs)) return false;
  return Date.now() - lastMessageMs > HOURS_24_MS;
}

// The chat-list preview must always show real message text, never an empty
// skip placeholder (rate_limited, blacklisted, etc. all log an empty-body
// row). `lm` picks the most recent message that actually has body text for
// the preview/timestamp; `latest` (any row, including skips) still drives the
// sort order so a contact who just triggered a skip event still bubbles up.
export function getChats(search = '') {
  const pattern = `%${search}%`;
  return db
    .prepare(
      `SELECT
         c.id AS contactId,
         c.name,
         c.number,
         c.is_group AS isGroup,
         c.group_enabled AS groupEnabled,
         c.group_mention_only AS groupMentionOnly,
         c.blacklisted,
         c.whitelisted,
         c.needs_owner_at AS needsOwnerAt,
         c.needs_owner_note AS needsOwnerNote,
         c.ai_paused AS aiPaused,
         c.opted_out_at AS optedOutAt,
         lm.body AS lastMessageBody,
         lm.direction AS lastMessageDirection,
         lm.status AS lastMessageStatus,
         lm.created_at AS lastMessageAt,
         COALESCE((
           SELECT COUNT(*) FROM messages um
           WHERE um.contact_id = c.id AND um.direction = 'in'
           AND um.created_at > COALESCE(c.last_read_at, '0001-01-01 00:00:00')
         ), 0) AS unreadCount
       FROM contacts c
       LEFT JOIN messages lm ON lm.id = (
         SELECT id FROM messages
         WHERE contact_id = c.id AND body IS NOT NULL AND body != ''
         ORDER BY id DESC LIMIT 1
       )
       LEFT JOIN messages latest ON latest.id = (
         SELECT id FROM messages WHERE contact_id = c.id ORDER BY id DESC LIMIT 1
       )
       WHERE (c.name LIKE ? OR c.number LIKE ?)
       ORDER BY COALESCE(latest.created_at, c.created_at) DESC`
    )
    .all(pattern, pattern);
}

export function getContactMessages(contactId, { limit = 50, beforeId } = {}) {
  let rows;
  if (beforeId) {
    rows = db
      .prepare('SELECT * FROM messages WHERE contact_id = ? AND id < ? ORDER BY id DESC LIMIT ?')
      .all(contactId, beforeId, limit);
  } else {
    rows = db.prepare('SELECT * FROM messages WHERE contact_id = ? ORDER BY id DESC LIMIT ?').all(contactId, limit);
  }
  return rows.reverse();
}

// ── Messages / logs ─────────────────────────────────────────────────────

const insertMessageStmt = db.prepare(`
  INSERT INTO messages (contact_id, contact_name, direction, body, status, prompt_tokens, completion_tokens, media)
  VALUES (@contactId, @contactName, @direction, @body, @status, @promptTokens, @completionTokens, @media)
`);

export function logMessage({
  contactId,
  contactName = null,
  direction,
  body = '',
  status = 'received',
  promptTokens = 0,
  completionTokens = 0,
  media = ''
}) {
  const info = insertMessageStmt.run({
    media,
    contactId,
    contactName,
    direction,
    body,
    status,
    promptTokens,
    completionTokens
  });
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid);
}

export function getRecentConversation(contactId, limit = 10) {
  const contact = getContactStmt.get(contactId);
  // A business never reads back what was said while the account was personal.
  const since = accountProfile().since || '';
  const cleared = contact?.memory_cleared_at || '0001-01-01 00:00:00';
  const clearedAt = since > cleared ? since : cleared;
  const rows = db
    .prepare(
      `SELECT direction, body, status, created_at, media FROM messages
       WHERE contact_id = ? AND direction IN ('in', 'out') AND status IN ('received', 'replied', 'owner')
       AND created_at > ?
       ORDER BY id DESC LIMIT ?`
    )
    .all(contactId, clearedAt, limit * 2);
  return rows.reverse();
}

// ── Processed message de-duplication ───────────────────────────────────

const hasProcessedMessageStmt = db.prepare('SELECT 1 FROM processed_messages WHERE message_id = ?');
const markProcessedMessageStmt = db.prepare(
  'INSERT OR IGNORE INTO processed_messages (message_id) VALUES (?)'
);

export function hasProcessedMessage(messageId) {
  return Boolean(hasProcessedMessageStmt.get(messageId));
}

export function markMessageProcessed(messageId) {
  markProcessedMessageStmt.run(messageId);
}

export function countRepliesInLastHour(contactId) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM messages
       WHERE contact_id = ? AND direction = 'out' AND status IN ('replied', 'drafted') AND media = ''
       AND created_at >= datetime('now', '-1 hours')`
    )
    .get(contactId);
  return row.count;
}

// ── Drafts (replies waiting for approval) ───────────────────────────────

// One per contact: a newer message makes the older draft out of date.
export function saveDraft({ contactId, contactName = null, incoming, reply }) {
  db.prepare('DELETE FROM drafts WHERE contact_id = ?').run(contactId);
  const info = db
    .prepare('INSERT INTO drafts (contact_id, contact_name, incoming, reply) VALUES (?, ?, ?, ?)')
    .run(contactId, contactName, incoming, reply);
  return db.prepare('SELECT * FROM drafts WHERE id = ?').get(info.lastInsertRowid);
}

export function getDraft(id) {
  return db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) || null;
}

export function listDrafts() {
  return db.prepare('SELECT * FROM drafts ORDER BY id DESC').all();
}

// Removes the draft and returns it, so it can only ever be sent once.
export function takeDraft(id) {
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id);
  if (draft) db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
  return draft || null;
}

export function discardDraft(id) {
  return db.prepare('DELETE FROM drafts WHERE id = ?').run(id).changes > 0;
}

export function discardDraftsFor(contactId) {
  return db.prepare('DELETE FROM drafts WHERE contact_id = ?').run(contactId).changes > 0;
}

// ── Reminders ───────────────────────────────────────────────────────────

export function addReminder({ contactId, contactName = null, text, dueAt }) {
  const info = db
    .prepare('INSERT OR IGNORE INTO reminders (contact_id, contact_name, text, due_at) VALUES (?, ?, ?, ?)')
    .run(contactId, contactName, text.slice(0, 300), dueAt.toISOString());
  return info.changes > 0;
}

export function listReminders() {
  return db.prepare('SELECT * FROM reminders WHERE sent_at IS NULL ORDER BY due_at LIMIT 50').all();
}

export function getDueReminders(now = new Date()) {
  return db.prepare('SELECT * FROM reminders WHERE sent_at IS NULL AND due_at <= ? ORDER BY due_at').all(now.toISOString());
}

export function markReminderSent(id) {
  db.prepare("UPDATE reminders SET sent_at = datetime('now') WHERE id = ?").run(id);
}

export function deleteReminder(id) {
  return db.prepare('DELETE FROM reminders WHERE id = ?').run(id).changes > 0;
}

// ── Push notifications ──────────────────────────────────────────────────

// A handful of devices is plenty; the oldest is dropped first.
export function addPushSubscription(endpoint) {
  db.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint) VALUES (?)').run(endpoint);
  db.prepare(
    'DELETE FROM push_subscriptions WHERE endpoint NOT IN (SELECT endpoint FROM push_subscriptions ORDER BY rowid DESC LIMIT 10)'
  ).run();
}

export function removePushSubscription(endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

export function listPushSubscriptions() {
  return db.prepare('SELECT endpoint FROM push_subscriptions').all();
}

export function addNotification({ title, body = '', url = '/', tag = '' }) {
  db.prepare('INSERT INTO notifications (title, body, url, tag) VALUES (?, ?, ?, ?)').run(title, body, url, tag);
  db.prepare('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 20)').run();
}

// What the service worker shows when a push wakes it.
export function getLatestNotification() {
  return (
    db
      .prepare(
        `SELECT title, body, url, tag FROM notifications
         WHERE created_at >= datetime('now', '-1 hours') ORDER BY id DESC LIMIT 1`
      )
      .get() || null
  );
}

// ── Telegram bot ────────────────────────────────────────────────────────

export function getTelegramAccount() {
  return db.prepare('SELECT * FROM telegram_account WHERE id = 1').get() || null;
}

const TELEGRAM_FIELDS = ['enabled', 'update_offset', 'owner_chat_id', 'owner_name', 'link_code', 'link_expires', 'last_error', 'username', 'name', 'token'];

export function updateTelegramAccount(patch) {
  const fields = Object.keys(patch).filter((f) => TELEGRAM_FIELDS.includes(f));
  if (fields.length) {
    db.prepare(`UPDATE telegram_account SET ${fields.map((f) => `${f} = @${f}`).join(', ')} WHERE id = 1`).run(patch);
  }
  return getTelegramAccount();
}

// Reconnecting the same bot keeps the owner link and place in the update
// queue; a different bot starts fresh.
export function saveTelegramAccount({ botId, username, name, token }) {
  const existing = getTelegramAccount();
  if (existing?.bot_id === botId) {
    return updateTelegramAccount({ username, name, token, enabled: 1, last_error: null });
  }
  db.prepare('INSERT OR REPLACE INTO telegram_account (id, bot_id, username, name, token) VALUES (1, ?, ?, ?, ?)').run(
    botId,
    username,
    name,
    token
  );
  return getTelegramAccount();
}

export function deleteTelegramAccount() {
  db.prepare('DELETE FROM telegram_account').run();
}

// ── Insights ────────────────────────────────────────────────────────────

export function getInsights(days, now = new Date()) {
  const { startUtc } = getZonedDayBoundsUtc(now, config.timezone);
  const todayKey = getZonedDateKey(now, config.timezone);
  const offsetMinutes = Math.round((Date.parse(`${todayKey}T00:00:00Z`) - startUtc.getTime()) / 60000);
  const shift = `${offsetMinutes >= 0 ? '+' : ''}${offsetMinutes} minutes`;
  const since = toSqliteUtc(new Date(startUtc.getTime() - (days - 1) * 86400000));
  const keys = Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(`${todayKey}T00:00:00Z`) - (days - 1 - i) * 86400000).toISOString().slice(0, 10)
  );
  const incoming = "direction = 'in' AND status = 'received'";

  const messages = new Map(
    db
      .prepare(
        `SELECT date(datetime(created_at, ?)) AS day,
                SUM(${incoming}) AS received, SUM(status = 'replied') AS replied
         FROM messages WHERE created_at >= ? GROUP BY day`
      )
      .all(shift, since)
      .map((r) => [r.day, r])
  );
  const costs = new Map(
    db.prepare('SELECT date, estimated_cost AS cost FROM daily_costs WHERE date >= ?').all(keys[0]).map((r) => [r.date, r.cost])
  );
  const hours = new Map(
    db
      .prepare(
        `SELECT CAST(strftime('%H', datetime(created_at, ?)) AS INTEGER) AS hour, COUNT(*) AS count
         FROM messages WHERE ${incoming} AND created_at >= ? GROUP BY hour`
      )
      .all(shift, since)
      .map((r) => [r.hour, r.count])
  );
  const people = db
    .prepare(
      `SELECT m.contact_id AS contactId, c.name, c.number, COUNT(*) AS count
       FROM messages m LEFT JOIN contacts c ON c.id = m.contact_id
       WHERE m.direction = 'in' AND m.status = 'received' AND m.created_at >= ?
       GROUP BY m.contact_id ORDER BY count DESC, m.contact_id`
    )
    .all(since);

  const perDay = keys.map((day) => ({
    day,
    received: messages.get(day)?.received || 0,
    replied: messages.get(day)?.replied || 0,
    cost: Number((costs.get(day) || 0).toFixed(5))
  }));
  const total = (field) => perDay.reduce((sum, d) => sum + d[field], 0);

  return {
    days,
    totals: { received: total('received'), replied: total('replied'), cost: Number(total('cost').toFixed(5)), people: people.length },
    perDay,
    perHour: Array.from({ length: 24 }, (_, hour) => ({ hour, count: hours.get(hour) || 0 })),
    topContacts: people.slice(0, 8)
  };
}

export function getLogs({ status, contactId, platform, limit = 200, offset = 0 } = {}) {
  let query = 'SELECT * FROM messages WHERE 1=1';
  const params = [];
  if (['telegram', 'whatsapp', 'messenger', 'instagram'].includes(platform)) query += ` AND ${platformSql('contact_id', platform)}`;
  if (status) {
    query += ' AND status = ?';
    params.push(status);
  }
  if (contactId) {
    query += ' AND contact_id = ?';
    params.push(contactId);
  }
  query += ' ORDER BY id DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  return db.prepare(query).all(...params);
}

// "Today" here always means the local calendar day in config.timezone
// (Asia/Dhaka by default), not raw UTC — so this lines up with the cost guard
// (FEATURE 2), which resets at local midnight, not server/UTC midnight.
export function getTodayStats() {
  const now = new Date();
  const { startUtc, endUtc } = getZonedDayBoundsUtc(now, config.timezone);
  const startStr = toSqliteUtc(startUtc);
  const endStr = toSqliteUtc(endUtc);

  const received = db
    .prepare("SELECT COUNT(*) AS c FROM messages WHERE direction = 'in' AND created_at >= ? AND created_at < ?")
    .get(startStr, endStr).c;
  const replied = db
    .prepare(
      "SELECT COUNT(*) AS c FROM messages WHERE direction = 'out' AND status = 'replied' AND created_at >= ? AND created_at < ?"
    )
    .get(startStr, endStr).c;
  const activeConversations = db
    .prepare('SELECT COUNT(DISTINCT contact_id) AS c FROM messages WHERE created_at >= ? AND created_at < ?')
    .get(startStr, endStr).c;

  const dateKey = getZonedDateKey(now, config.timezone);
  const cost = getDailyCost(dateKey);
  const costLimitDaily = Number(getSetting('costLimitDaily', config.defaults.costLimitDaily));

  return {
    messagesReceived: received,
    repliesSent: replied,
    activeConversations,
    estimatedCostToday: Number(cost.estimatedCost.toFixed(4)),
    costLimitDaily,
    costLimitReached: cost.estimatedCost >= costLimitDaily
  };
}

// ── FEATURE 2: daily API cost tracking ─────────────────────────────────────
// Keyed by local calendar date (config.timezone) so the total naturally resets
// at local midnight — no separate reset job needed, a new date just starts a
// fresh row.

export function getDailyCost(date) {
  const row = db.prepare('SELECT * FROM daily_costs WHERE date = ?').get(date);
  if (!row) {
    return { date, promptTokens: 0, completionTokens: 0, estimatedCost: 0, limitAlertSent: false };
  }
  return {
    date: row.date,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    estimatedCost: row.estimated_cost,
    limitAlertSent: Boolean(row.limit_alert_sent)
  };
}

const upsertDailyCostStmt = db.prepare(`
  INSERT INTO daily_costs (date, prompt_tokens, completion_tokens, estimated_cost)
  VALUES (@date, @promptTokens, @completionTokens, @cost)
  ON CONFLICT(date) DO UPDATE SET
    prompt_tokens = prompt_tokens + excluded.prompt_tokens,
    completion_tokens = completion_tokens + excluded.completion_tokens,
    estimated_cost = estimated_cost + excluded.estimated_cost
`);

export function addDailyCost(date, promptTokens, completionTokens, cost) {
  upsertDailyCostStmt.run({ date, promptTokens, completionTokens, cost });
  return getDailyCost(date);
}

export function markCostAlertSent(date) {
  db.prepare(
    `INSERT INTO daily_costs (date, limit_alert_sent) VALUES (?, 1)
     ON CONFLICT(date) DO UPDATE SET limit_alert_sent = 1`
  ).run(date);
}

// ── FEATURE 4: daily summary ───────────────────────────────────────────────

export function insertSummary({ periodStart, periodEnd, content, messageCount, repliedCount, contactCount, trigger }) {
  const info = db
    .prepare(
      `INSERT INTO summaries (period_start, period_end, content, message_count, replied_count, contact_count, trigger)
       VALUES (@periodStart, @periodEnd, @content, @messageCount, @repliedCount, @contactCount, @trigger)`
    )
    .run({ periodStart, periodEnd, content, messageCount, repliedCount, contactCount, trigger });
  return db.prepare('SELECT * FROM summaries WHERE id = ?').get(info.lastInsertRowid);
}

export function listSummaries({ limit = 30, offset = 0 } = {}) {
  return db.prepare('SELECT * FROM summaries ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset);
}

// Personal (non-group) chat messages in (sinceIso, untilIso], for the daily
// summary generator. Only real conversation turns are included — the empty-body
// skip rows (rate_limited, blacklisted, etc.) are deliberately excluded.
export function getMessagesForSummary(sinceIso, untilIso) {
  return db
    .prepare(
      `SELECT m.contact_id AS contactId, m.contact_name AS contactName, m.direction, m.body, m.status, m.created_at AS createdAt
       FROM messages m
       JOIN contacts c ON c.id = m.contact_id
       WHERE c.is_group = 0
         AND m.created_at > ? AND m.created_at <= ?
         AND ((m.direction = 'in' AND m.status = 'received') OR (m.direction = 'out' AND m.status IN ('replied', 'owner')))
       ORDER BY m.contact_id, m.id ASC`
    )
    .all(sinceIso, untilIso);
}

// Called on graceful shutdown (SIGTERM/SIGINT) so WAL data is checkpointed
// and the file handle is released cleanly before the process exits.
export function closeDb() {
  db.close();
}

// ── FIX 5: diagnostics ──────────────────────────────────────────────────

export function getMessageCount() {
  return db.prepare('SELECT COUNT(*) AS c FROM messages').get().c;
}

export function getLastMessageTimestamps() {
  const lastIncoming = db
    .prepare("SELECT created_at FROM messages WHERE direction = 'in' AND status = 'received' ORDER BY id DESC LIMIT 1")
    .get();
  const lastReply = db
    .prepare("SELECT created_at FROM messages WHERE direction = 'out' AND status = 'replied' ORDER BY id DESC LIMIT 1")
    .get();
  return {
    lastIncomingAt: lastIncoming?.created_at || null,
    lastReplyAt: lastReply?.created_at || null
  };
}

// ── Widget ────────────────────────────────────────────────────────────

export function getWidgetConfig() {
  return db.prepare('SELECT * FROM widget_config WHERE id = 1').get() || null;
}

export function saveWidgetConfig({ widgetId, name, domains, color, greeting, enabled }) {
  const existing = getWidgetConfig();
  if (existing) {
    db.prepare(
      `UPDATE widget_config SET name = ?, domains = ?, color = ?, greeting = ?, enabled = ? WHERE id = 1`
    ).run(name, domains, color || '#6366f1', greeting || '', enabled ? 1 : 0);
  } else {
    db.prepare(
      `INSERT INTO widget_config (id, widget_id, name, domains, color, greeting, enabled) VALUES (1, ?, ?, ?, ?, ?, ?)`
    ).run(widgetId, name, domains, color || '#6366f1', greeting || '', enabled ? 1 : 0);
  }
  return getWidgetConfig();
}

export function deleteWidgetConfig() {
  db.prepare('DELETE FROM widget_config WHERE id = 1').run();
}

// The business's sections are stored under their own names, a person's under "me.".
const sectionKey = (section) => (isBusiness() ? section : `me.${section}`);

export function getKnowledgeBase() {
  const rows = new Map(db.prepare('SELECT section, content FROM knowledge_base').all().map((r) => [r.section, r.content]));
  const usable = sectionsFor(isBusiness());
  // A personal account's shop sections stay stored but read as empty.
  return Object.fromEntries(KB_SECTIONS.map((s) => [s, usable.includes(s) ? rows.get(sectionKey(s)) || '' : '']));
}

// Only when the owner asks: brings what they wrote on their personal account
// into the business, without overwriting anything the business already has.
export function copyPersonalProfile() {
  if (!isBusiness()) return 0;
  let copied = 0;
  for (const key of PROFILE_SETTINGS) {
    const own = getSettingStmt.get(key);
    if (own && !getSettingStmt.get(`biz.${key}`)) {
      setSettingStmt.run(`biz.${key}`, own.value);
      copied += 1;
    }
  }
  copied += db
    .prepare("INSERT OR IGNORE INTO knowledge_base (section, content) SELECT substr(section, 4), content FROM knowledge_base WHERE section LIKE 'me.%'")
    .run().changes;
  return copied;
}

export function saveKnowledgeSection(section, content) {
  if (!sectionsFor(isBusiness()).includes(section)) return;
  db.prepare(
    `INSERT INTO knowledge_base (section, content) VALUES (?, ?)
     ON CONFLICT(section) DO UPDATE SET content = excluded.content, updated_at = datetime('now')`
  ).run(sectionKey(section), String(content || '').slice(0, section === 'persona' ? MAX_PERSONA : MAX_SECTION));
}

// A file the assistant or the owner sent in this chat: what the website widget
// may show that visitor.
export function contactHasMedia(contactId, file) {
  return Boolean(db.prepare("SELECT 1 FROM messages WHERE contact_id = ? AND media = ? AND direction = 'out'").get(contactId, file));
}

export function mediaInUse(file) {
  return Boolean(
    db.prepare("SELECT 1 FROM settings WHERE key IN ('welcomeMedia', 'biz.welcomeMedia') AND value = ?").get(file) ||
      db.prepare('SELECT 1 FROM messages WHERE media = ?').get(file)
  );
}

export default db;
