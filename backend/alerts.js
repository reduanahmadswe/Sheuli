// Tells the super admin when something is wrong on the server (a user's bot
// that keeps crashing or never starts). Every alert is kept in the master DB
// for the admin panel, and also sent to Telegram and/or email when set up:
//   ALERT_TELEGRAM_BOT_TOKEN + ALERT_TELEGRAM_CHAT_ID  (a bot made with @BotFather)
//   ALERT_EMAIL (default: SUPER_ADMIN_EMAIL), sent through SMTP (mailer.js)
// The same alert key is sent at most once per ALERT_REPEAT_MINUTES (60).
import { storeAlert } from './security.js';
import { mailConfig, sendMail, brandedEmail } from './mailer.js';

export function alertChannels(env = process.env) {
  const token = String(env.ALERT_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env.ALERT_TELEGRAM_CHAT_ID || '').trim();
  const email = String(env.ALERT_EMAIL || env.SUPER_ADMIN_EMAIL || '').trim();
  return {
    telegram: Boolean(token && chatId),
    email: Boolean(email && mailConfig(env).enabled),
    emailTo: email
  };
}

export function createAlerter({ env = process.env, log = { warn() {}, info() {} }, send = fetch, now = () => Date.now() } = {}) {
  const last = new Map();
  const repeatMs = (Number(env.ALERT_REPEAT_MINUTES) || 60) * 60_000;

  async function toTelegram(text) {
    const token = String(env.ALERT_TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(env.ALERT_TELEGRAM_CHAT_ID || '').trim();
    const res = await send(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3900), disable_web_page_preview: true })
    });
    if (!res.ok) throw new Error(`Telegram answered ${res.status}`);
  }

  // Resolves to the channels it reached. Never throws.
  return async function alert({ key, kind = 'server', title, body = '', userId = null }) {
    const id = key || `${kind}:${title}`;
    const at = now();
    if (last.has(id) && at - last.get(id) < repeatMs) return [];
    last.set(id, at);

    const channels = alertChannels(env);
    const delivered = [];
    const text = `⚠️ Sheuli: ${title}${body ? `\n\n${body}` : ''}`;
    if (channels.telegram) {
      try {
        await toTelegram(text);
        delivered.push('telegram');
      } catch (err) {
        log.warn({ err: err.message }, 'Alert not sent to Telegram');
      }
    }
    if (channels.email) {
      try {
        const mail = brandedEmail({ title: `⚠️ ${title}`, lines: body ? body.split('\n') : [] });
        await sendMail({ to: channels.emailTo, subject: `Sheuli alert: ${title}`, ...mail }, env);
        delivered.push('email');
      } catch (err) {
        log.warn({ err: err.message }, 'Alert not sent by email');
      }
    }
    try {
      storeAlert({ kind, title, body, userId, delivered });
    } catch (err) {
      log.warn({ err: err.message }, 'Alert not stored');
    }
    log.warn({ kind, title, delivered }, 'Admin alert');
    return delivered;
  };
}

// Counts crashes per bot: `crashed(userId)` returns true when this crash is
// the `limit`th within `windowMs`, the moment to raise an alert.
export function createCrashCounter({ limit = 3, windowMs = 10 * 60_000, now = () => Date.now() } = {}) {
  const crashes = new Map();
  return {
    crashed(userId) {
      const at = now();
      const recent = (crashes.get(userId) || []).filter((t) => at - t < windowMs);
      recent.push(at);
      crashes.set(userId, recent);
      return recent.length >= limit;
    },
    count: (userId) => (crashes.get(userId) || []).filter((t) => now() - t < windowMs).length,
    clear: (userId) => crashes.delete(userId)
  };
}
