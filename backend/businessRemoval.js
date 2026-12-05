// "Delete business": erases what belongs to the business from the account's own
// database. Chats and contacts stay, and so does everything personal.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const TABLES = ['products', 'orders', 'order_drafts', 'invoices', 'email_messages', 'email_rules', 'broadcast_recipients', 'broadcasts', 'customer_messages', 'followups', 'comment_log', 'widget_config'];
const SETTINGS = ['orderSettings', 'invoiceSettings', 'catalogSource', 'emailSettings', 'broadcastDailyLimit', 'broadcastFooter', 'followUpSettings', 'messageTemplates', 'commentSettings'];

export function purgeBusinessData(tenantDir) {
  const file = path.join(tenantDir, 'data', 'sheuli.db');
  if (!fs.existsSync(file)) return { erased: false };
  const db = new Database(file);
  try {
    const has = (table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
    db.transaction(() => {
      for (const table of TABLES) if (has(table)) db.prepare(`DELETE FROM ${table}`).run();
      if (has('settings')) {
        db.prepare("DELETE FROM settings WHERE key LIKE 'biz.%'").run();
        for (const key of SETTINGS) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
      }
      // The personal account's sections are the ones named "me.…".
      if (has('knowledge_base')) db.prepare("DELETE FROM knowledge_base WHERE section NOT LIKE 'me.%'").run();
    })();
  } finally {
    db.close();
  }
  fs.rmSync(path.join(tenantDir, 'data', 'product-images'), { recursive: true, force: true });
  return { erased: true };
}
