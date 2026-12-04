// Removing an account from the super-admin panel. Everything goes at once and
// for good: the login, business details, Google access, points history and
// usage, payment requests, and the person's folder (chats, contacts,
// settings, backups and the WhatsApp session). Only the bare transaction IDs
// of accepted payments are kept (used_trx), so a payment cannot be claimed twice.
import fs from 'node:fs';
import path from 'node:path';
import { getMasterDb } from './master.js';
import { isProtectedAccount, isSuperAdmin } from './roles.js';

export const KEEP_DAYS = 30;
const DAY_MS = 86400000;

// Why `actor` may not delete `target`, or null if they may.
export function deletionError({ actor, target, envAdminEmail }) {
  if (target.id === actor.id) return 'You cannot delete your own account.';
  if (isProtectedAccount(target, envAdminEmail)) return 'This super admin is set in the server .env and cannot be deleted.';
  if (isSuperAdmin(target)) return 'Make this super admin a normal user first.';
  const pending = getMasterDb().prepare("SELECT COUNT(*) AS n FROM topup_requests WHERE user_id = ? AND status = 'pending'").get(target.id).n;
  if (pending) return 'This user has a payment waiting. Approve or reject it first.';
  return null;
}

// The last day this account cost anything: the sign of someone really using it.
export function lastUsedOn(userId) {
  return getMasterDb().prepare('SELECT MAX(date) AS day FROM usage_daily WHERE user_id = ?').get(userId).day || null;
}

// The bot must already be stopped.
export function deleteAccount({ userId, tenantsDir }) {
  const db = getMasterDb();
  db.transaction(() => {
    db.prepare('DELETE FROM business_members WHERE user_id = ? OR business_id IN (SELECT id FROM businesses WHERE owner_user_id = ?)').run(userId, userId);
    db.prepare('DELETE FROM businesses WHERE owner_user_id = ?').run(userId);
    for (const table of ['google_calendar', 'google_sheets', 'google_gmail', 'meta_pages']) {
      db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
    }
    db.prepare(
      `INSERT OR IGNORE INTO used_trx (method_kind, trx_id)
       SELECT method_kind, trx_id FROM topup_requests WHERE user_id = ? AND status != 'rejected'`
    ).run(userId);
    db.prepare('DELETE FROM topup_requests WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM credit_log WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM usage_daily WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();

  const folder = path.join(tenantsDir, String(Number(userId)));
  const hadFolder = fs.existsSync(folder);
  fs.rmSync(folder, { recursive: true, force: true });
  return { erased: hadFolder };
}

// Older versions set deleted folders aside here for a grace period; this
// erases what is left of them. The time is read from the folder name.
export function purgeDeleted(deletedDir, now = Date.now()) {
  if (!fs.existsSync(deletedDir)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(deletedDir)) {
    const match = /^\d+-(\d+)$/.exec(name);
    if (!match || now - Number(match[1]) < KEEP_DAYS * DAY_MS) continue;
    fs.rmSync(path.join(deletedDir, name), { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}
