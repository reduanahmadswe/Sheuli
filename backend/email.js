// The email channel of a business account: new Gmail is read, matched against
// the owner's sender rules, and either answered, kept as a draft to approve,
// ignored or blocked. Nothing received before the mailbox was connected (or
// replies were switched back on) is ever answered.
import config from './config.js';
import logger from './logger.js';
import { getDb, getSetting, setSetting } from './db.js';
import { accountProfile } from './account.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { notify } from './push.js';
import { createGmailService } from './services/gmail.js';
import { writeEmailReply } from './emailWriter.js';
import { header, decodeWords, parseAddress, messageText, automatedReason, normalizePattern, ruleFor, buildMime, replySubject, RULE_ACTIONS } from './emailParse.js';
import { DEFAULT_DESIGN, validateDesign, renderEmail } from './emailTemplate.js';
import { CatalogError } from './sheetParse.js';

export const CHECK_EVERY_MS = 2 * 60 * 1000;
// Auto replies in a rolling window; past these a reply waits for approval, so
// two robots can never keep writing to each other.
export const AUTO_PER_SENDER_PER_DAY = 3;
export const AUTO_PER_HOUR = 20;
const MAX_PER_CHECK = 10;
export const DEFAULT_ACTIONS = ['draft', 'auto', 'ignore'];

export const gmailService = () => createGmailService({ userId: config.tenantMode ? config.tenantId : null });

export function getEmailSettings() {
  const saved = getSetting('emailSettings', null) || {};
  return {
    enabled: saved.enabled !== false,
    defaultAction: DEFAULT_ACTIONS.includes(saved.defaultAction) ? saved.defaultAction : 'draft',
    resumedAt: Number(saved.resumedAt) || 0,
    design: { ...DEFAULT_DESIGN, ...saved.design }
  };
}

export function saveEmailSettings(input = {}, now = Date.now()) {
  const next = getEmailSettings();
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') throw new CatalogError('That setting must be on or off.');
    // Mail that arrived while it was off stays for the owner.
    if (input.enabled && !next.enabled) next.resumedAt = now;
    next.enabled = input.enabled;
  }
  if (input.defaultAction !== undefined) {
    if (!DEFAULT_ACTIONS.includes(input.defaultAction)) throw new CatalogError('Choose what to do with new email.');
    next.defaultAction = input.defaultAction;
  }
  if (input.design !== undefined) next.design = validateDesign(input.design, next.design);
  setSetting('emailSettings', next);
  return next;
}

export const listRules = () => getDb().prepare('SELECT pattern, action FROM email_rules ORDER BY pattern').all();

export function saveRule({ pattern, action } = {}) {
  const clean = normalizePattern(pattern);
  if (!clean) throw new CatalogError('Write an email address, or @domain.com for a whole domain.');
  if (!RULE_ACTIONS.includes(action)) throw new CatalogError('Choose what to do with this sender.');
  if (listRules().length >= 500) throw new CatalogError('You have too many rules. Remove some first.');
  getDb().prepare('INSERT INTO email_rules (pattern, action) VALUES (?, ?) ON CONFLICT(pattern) DO UPDATE SET action = excluded.action').run(clean, action);
}

export const removeRule = (pattern) => getDb().prepare('DELETE FROM email_rules WHERE pattern = ?').run(String(pattern || '').toLowerCase());

const COLUMNS = 'id, from_email AS fromEmail, from_name AS fromName, subject, body, reply, status, reason, received_at AS receivedAt';
export const listMessages = () =>
  getDb().prepare(`SELECT ${COLUMNS} FROM email_messages WHERE status NOT IN ('blocked', 'skipped') ORDER BY received_at DESC LIMIT 50`).all();

const find = (id) => getDb().prepare('SELECT * FROM email_messages WHERE id = ?').get(String(id));
const setStatus = (id, status, reason = '', reply) =>
  getDb()
    .prepare("UPDATE email_messages SET status = ?, reason = ?, reply = COALESCE(?, reply), updated_at = datetime('now') WHERE id = ?")
    .run(status, reason, reply ?? null, id);

function insert(row) {
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO email_messages (id, thread_id, from_email, from_name, subject, body, message_id, refs, reply, status, reason, received_at)
       VALUES (@id, @threadId, @fromEmail, @fromName, @subject, @body, @messageId, @refs, @reply, @status, @reason, @receivedAt)`
    )
    .run({ threadId: '', fromEmail: '', fromName: '', subject: '', body: '', messageId: '', refs: '', reply: '', reason: '', ...row });
}

const autoSentSince = (modifier, fromEmail) =>
  getDb()
    .prepare(`SELECT COUNT(*) AS n FROM email_messages WHERE reason = 'auto' AND status IN ('sent', 'sending') AND updated_at >= datetime('now', ?)${fromEmail ? ' AND from_email = ?' : ''}`)
    .get(...(fromEmail ? [modifier, fromEmail] : [modifier])).n;

// SQLite's UTC "YYYY-MM-DD HH:MM:SS".
const sqliteMs = (value) => Date.parse(`${String(value || '').replace(' ', 'T')}Z`) || 0;

export function createEmailChannel({ gmail = gmailService, write = writeEmailReply, now = () => Date.now() } = {}) {
  let running = false;
  let lastRun = 0;

  // Sends the designed reply in the same Gmail thread. Marked "sending" first:
  // if anything dies on the way it is never sent a second time by itself.
  async function deliver(id, text, { automatic }) {
    const row = find(id);
    const service = gmail();
    const { design } = getEmailSettings();
    const { business } = accountProfile();
    const rendered = renderEmail({ design, business, body: text });
    const mime = buildMime({
      from: service.connection().google_email,
      fromName: business?.name || '',
      to: row.from_email,
      toName: row.from_name,
      subject: replySubject(row.subject),
      ...rendered,
      inReplyTo: row.message_id,
      references: row.refs,
      automatic
    });
    setStatus(id, 'sending', automatic ? 'auto' : 'approved', text);
    try {
      await service.send(mime, row.thread_id);
    } catch (err) {
      setStatus(id, 'draft', 'send_failed');
      throw err;
    }
    setStatus(id, 'sent', automatic ? 'auto' : 'approved');
  }

  async function handle(raw, since) {
    const from = parseAddress(header(raw, 'Reply-To')) || parseAddress(header(raw, 'From'));
    const sender = parseAddress(header(raw, 'From'));
    const receivedAt = Number(raw.internalDate) || now();
    const base = { id: String(raw.id), threadId: String(raw.threadId || ''), receivedAt: new Date(receivedAt).toISOString() };
    const own = String(gmail().connection()?.google_email || '').toLowerCase();

    if (receivedAt < since || sender?.email === own || from?.email === own) return insert({ ...base, status: 'skipped', reason: 'old_or_own' });
    const robot = automatedReason(raw, sender) || automatedReason(raw, from);
    if (robot) return insert({ ...base, status: 'skipped', reason: robot });

    const settings = getEmailSettings();
    const rules = listRules();
    // A blocked sender stays blocked whatever Reply-To says.
    const bySender = ruleFor(sender.email, rules);
    const action = bySender === 'block' ? 'block' : ruleFor(from.email, rules) || bySender || settings.defaultAction;
    if (action === 'block') return insert({ ...base, status: 'blocked' });

    const mail = {
      ...base,
      fromEmail: from.email,
      fromName: from.name || sender.name,
      subject: decodeWords(header(raw, 'Subject')).slice(0, 300),
      body: messageText(raw),
      messageId: header(raw, 'Message-ID').slice(0, 500),
      refs: header(raw, 'References').slice(-2000)
    };
    if (action === 'ignore') return insert({ ...mail, status: 'ignored' });

    let result = null;
    try {
      result = await write(mail);
    } catch (err) {
      logger.warn({ err: err.message }, 'Could not write an email reply');
    }
    if (result) await recordApiCost(result.model, result.promptTokens, result.completionTokens, 'email', result.cachedTokens);
    if (!result?.reply) {
      insert({ ...mail, status: 'draft', reason: 'ai_failed' });
      return null;
    }

    // Only a rule or default that says so sends alone, and never past the limits.
    // A Reply-To pointing somewhere else always waits for the owner.
    let reason = '';
    if (action === 'auto') {
      if (from.email !== sender.email) reason = 'reply_to';
      else if (autoSentSince('-1 day', from.email) >= AUTO_PER_SENDER_PER_DAY || autoSentSince('-1 hour') >= AUTO_PER_HOUR) reason = 'limit';
    }
    insert({ ...mail, reply: result.reply, status: 'draft', reason });
    if (action === 'auto' && !reason) return deliver(mail.id, result.reply, { automatic: true });
    notify('email', `${mail.fromName || mail.fromEmail}: ${mail.subject}`).catch((err) => logger.warn({ err: err.message }, 'Email notification failed'));
    return null;
  }

  async function check() {
    if (running) return;
    const service = gmail();
    const settings = getEmailSettings();
    if (!settings.enabled || accountProfile().accountType !== 'business' || !service.connected()) return;
    running = true;
    lastRun = now();
    try {
      const since = Math.max(sqliteMs(service.connection().connected_at), settings.resumedAt);
      const fresh = (await service.listNew(since)).filter((id) => !find(id)).slice(0, MAX_PER_CHECK);
      for (const id of fresh) {
        // Without credit the mail simply waits for the next check.
        if (!hasCredit() || isCostLimitReached()) break;
        try {
          await handle(await service.get(id), since);
        } catch (err) {
          logger.warn({ err: err.message }, 'Could not handle an email');
        }
      }
      setSetting('emailStatus', { checkedAt: new Date(now()).toISOString(), error: '' });
    } catch (err) {
      setSetting('emailStatus', { checkedAt: new Date(now()).toISOString(), error: err instanceof CatalogError ? err.message : 'Could not reach Gmail.' });
      throw err;
    } finally {
      running = false;
    }
  }

  return {
    check,
    checkIfDue: async () => {
      if (now() - lastRun >= CHECK_EVERY_MS) await check();
    },
    // The owner approved (and perhaps edited) a draft.
    async send(id, text) {
      const body = String(text ?? '').trim().slice(0, 8000);
      if (!body) throw new CatalogError('Write the reply first.');
      const row = find(id);
      if (!row || !['draft', 'ignored'].includes(row.status)) throw new CatalogError('This email was already handled.', 409);
      if (!gmail().connected()) throw new CatalogError('Gmail is not connected.', 409);
      await deliver(row.id, body, { automatic: false });
    },
    discard(id) {
      const row = find(id);
      if (!row || row.status !== 'draft') throw new CatalogError('This email was already handled.', 409);
      setStatus(row.id, 'ignored');
    }
  };
}

export const emailChannel = createEmailChannel();
