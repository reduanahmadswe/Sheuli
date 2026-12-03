// Removing an account from the super-admin panel. The login and everything
// linked to it go at once. The person's folder (chats, contacts, WhatsApp
// session) is moved aside and erased after a grace period, so one wrong click
// can still be undone on the server. Payment and usage records stay: they are
// the shop's own accounts.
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
export function deleteAccount({ userId, tenantsDir, deletedDir, now = new Date() }) {
  const db = getMasterDb();
  db.transaction(() => {
    db.prepare('DELETE FROM business_members WHERE user_id = ? OR business_id IN (SELECT id FROM businesses WHERE owner_user_id = ?)').run(userId, userId);
    db.prepare('DELETE FROM businesses WHERE owner_user_id = ?').run(userId);
    for (const table of ['google_calendar', 'google_sheets', 'google_gmail']) {
      db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();

  const from = path.join(tenantsDir, String(Number(userId)));
  if (!fs.existsSync(from)) return { folder: null };
  fs.mkdirSync(deletedDir, { recursive: true });
  const folder = path.join(deletedDir, `${Number(userId)}-${now.getTime()}`);
  fs.renameSync(from, folder);
  return { folder };
}

// Erases set-aside folders older than the grace period. The time is read from
// the folder name, so copying or restoring files does not reset it.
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
