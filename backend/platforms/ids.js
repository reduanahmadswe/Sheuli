// Which channel a contact belongs to is part of its id. WhatsApp ids keep the
// shape WhatsApp gives them (…@c.us, …@lid), so nothing stored before changes;
// every other channel adds a prefix. Dependency-free.
export const TELEGRAM_PREFIX = 'tg:';

export const PLATFORM_LABELS = { whatsapp: 'WhatsApp', telegram: 'Telegram' };

export function platformOf(contactId) {
  return String(contactId || '').startsWith(TELEGRAM_PREFIX) ? 'telegram' : 'whatsapp';
}

export const platformLabel = (contactId) => PLATFORM_LABELS[platformOf(contactId)];

export const telegramContactId = (chatId) => `${TELEGRAM_PREFIX}${chatId}`;

export const telegramChatId = (contactId) => String(contactId).slice(TELEGRAM_PREFIX.length);

// A one-to-one Telegram chat: the id is a positive number (groups are negative).
export const isPrivateTelegramId = (contactId) => /^tg:\d{1,20}$/.test(String(contactId || ''));
