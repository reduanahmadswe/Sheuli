// Which channel a contact belongs to is part of its id. WhatsApp ids keep the
// shape WhatsApp gives them (…@c.us, …@lid), so nothing stored before changes;
// every other channel adds a prefix. Dependency-free.
export const TELEGRAM_PREFIX = 'tg:';

export const MESSENGER_PREFIX = 'fb:';
export const INSTAGRAM_PREFIX = 'ig:';

export const WIDGET_PREFIX = 'web:';

export const PLATFORM_LABELS = { whatsapp: 'WhatsApp', telegram: 'Telegram', messenger: 'Messenger', instagram: 'Instagram', widget: 'Website' };

const PREFIXES = { telegram: TELEGRAM_PREFIX, messenger: MESSENGER_PREFIX, instagram: INSTAGRAM_PREFIX, widget: WIDGET_PREFIX };

export function platformOf(contactId) {
  const id = String(contactId || '');
  for (const [platform, prefix] of Object.entries(PREFIXES)) if (id.startsWith(prefix)) return platform;
  return 'whatsapp';
}

// An SQL condition on an id column for one channel. WhatsApp is everything
// without a prefix. Only fixed strings go in, never user input.
export function platformSql(column, platform) {
  if (PREFIXES[platform]) return `${column} LIKE '${PREFIXES[platform]}%'`;
  if (platform === 'whatsapp') return Object.values(PREFIXES).map((p) => `${column} NOT LIKE '${p}%'`).join(' AND ');
  return '1=1';
}

// Messenger and Instagram ids carry the page (or Instagram account) the
// person wrote to, so a reply goes out through the same one:
// fb:<pageId>:<psid>, ig:<instagramId>:<igsid>.
export const metaContactId = (platform, accountId, senderId) =>
  `${platform === 'instagram' ? INSTAGRAM_PREFIX : MESSENGER_PREFIX}${accountId}:${senderId}`;

export function parseMetaContactId(contactId) {
  const match = /^(fb|ig):(\d{1,30}):(\d{1,40})$/.exec(String(contactId || ''));
  if (!match) return null;
  return { platform: match[1] === 'ig' ? 'instagram' : 'messenger', accountId: match[2], senderId: match[3] };
}

export const platformLabel = (contactId) => PLATFORM_LABELS[platformOf(contactId)];

export const widgetContactId = (widgetId, visitorId) => `${WIDGET_PREFIX}${widgetId}:${visitorId}`;

export function parseWidgetContactId(contactId) {
  const match = /^web:([a-zA-Z0-9_-]{8,40}):([a-zA-Z0-9_-]{8,40})$/.exec(String(contactId || ''));
  if (!match) return null;
  return { widgetId: match[1], visitorId: match[2] };
}

export const telegramContactId = (chatId) => `${TELEGRAM_PREFIX}${chatId}`;

export const telegramChatId = (contactId) => String(contactId).slice(TELEGRAM_PREFIX.length);

// A one-to-one Telegram chat: the id is a positive number (groups are negative).
export const isPrivateTelegramId = (contactId) => /^tg:\d{1,20}$/.test(String(contactId || ''));
