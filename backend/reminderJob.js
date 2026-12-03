// Sends reminders that have come due to the owner's own chat.
import config from './config.js';
import logger from './logger.js';
import { getDueReminders, markReminderSent } from './db.js';
import { sendOwnerNote } from './platforms/registry.js';
import { platformOf } from './platforms/ids.js';
import { formatWhen } from './reminders.js';
import { notify } from './push.js';

// A reminder this late (the app was off) is no longer useful.
const TOO_LATE_MS = 24 * 60 * 60 * 1000;
let running = false;
// So a reminder waiting for a connection does not notify the phone every minute.
const notified = new Set();

export async function sendDueReminders(now = new Date()) {
  if (running) return;
  running = true;
  try {
    for (const reminder of getDueReminders(now)) {
      const due = new Date(reminder.due_at);
      if (now - due <= TOO_LATE_MS) {
        const who = reminder.contact_name ? `${reminder.contact_name}: ` : '';
        if (!notified.has(reminder.id)) {
          notified.add(reminder.id);
          await notify('reminder', `${who}${reminder.text}`).catch(() => {});
        }
        try {
          await sendOwnerNote(`*Reminder* (${formatWhen(due, config.timezone)})\n${who}"${reminder.text}"`, {
            prefer: platformOf(reminder.contact_id)
          });
        } catch (err) {
          // Not connected: try again on the next tick.
          logger.debug({ err: err?.message || err }, 'Reminder waiting for a connection');
          continue;
        }
      }
      markReminderSent(reminder.id);
    }
  } finally {
    running = false;
  }
}
