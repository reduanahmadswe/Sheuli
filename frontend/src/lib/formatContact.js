export const isTelegramId = (id) => /^tg:-?\d+$/.test(String(id || ''));
export const isMessengerId = (id) => /^fb:\d+:\d+$/.test(String(id || ''));
export const isInstagramId = (id) => /^ig:\d+:\d+$/.test(String(id || ''));
export const isWidgetId = (id) => /^web:[a-zA-Z0-9_-]+:[a-zA-Z0-9_-]+$/.test(String(id || ''));

// The channel a contact id belongs to, as shown to people.
export function channelName(id) {
  if (isTelegramId(id)) return 'Telegram';
  if (isMessengerId(id)) return 'Messenger';
  if (isInstagramId(id)) return 'Instagram';
  if (isWidgetId(id)) return 'Website';
  return 'WhatsApp';
}

export function isRawId(str) {
  if (!str) return true;
  const s = String(str).trim();
  if (s.includes('@c.us') || s.includes('@lid') || s.includes('@g.us') || s.includes('@newsletter')) return true;
  if (/^\d{10,}$/.test(s)) return true;
  if (isTelegramId(s) || isMessengerId(s) || isInstagramId(s) || isWidgetId(s)) return true;
  return false;
}

export function formatPhoneNumber(num) {
  if (!num) return '';
  const s = String(num).replace('@c.us', '').replace('@lid', '').replace('@g.us', '').trim();
  if (!s) return '';
  if (isTelegramId(s)) return `Telegram ${s.slice(3)}`;
  if (isMessengerId(s)) return 'Messenger';
  if (isInstagramId(s)) return 'Instagram';
  if (s.startsWith('+')) return s;
  if (/^\d+$/.test(s)) return `+${s}`;
  return s;
}

export function getDisplayName(name, number, contactId = '') {
  const cleanName = name && typeof name === 'string' ? name.trim() : '';
  if (cleanName && !isRawId(cleanName)) {
    return cleanName;
  }

  const cleanNum = number || contactId;
  const formatted = formatPhoneNumber(cleanNum);
  if (formatted) {
    return formatted;
  }

  if (cleanName) return cleanName;
  return 'Unknown Contact';
}
