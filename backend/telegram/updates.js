// Reading Telegram messages into the shapes the shared pipeline understands.
// Pure functions, no network.

export const MAX_VOICE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VOICE_SECONDS = 10 * 60;

// Attachments the assistant does not open, with the same labels WhatsApp uses
// (chatFilter.js). Order matters: an animation also arrives as a document.
const LABELS = [
  ['video', '[Video]'],
  ['video_note', '[Video]'],
  ['animation', '[Video]'],
  ['document', '[Document]'],
  ['sticker', '[Sticker]'],
  ['venue', '[Location]'],
  ['location', '[Location]'],
  ['contact', '[Contact card]']
];

// Returns { content, kind, caption, durationSec, file } or null for service
// messages (someone joined, a pinned message…), which need no answer.
export function describeTelegramMessage(message = {}) {
  const caption = String(message.caption || '').trim();
  const withCaption = (label) => ({ content: [label, caption].filter(Boolean).join(' '), kind: null, caption, durationSec: 0, file: null });

  const voice = message.voice || message.audio;
  if (voice) {
    const duration = Number(voice.duration) || 0;
    const readable = duration <= MAX_VOICE_SECONDS && Number(voice.file_size || 0) <= MAX_VOICE_BYTES;
    return {
      ...withCaption('[Voice Note Received]'),
      kind: 'voice',
      durationSec: duration,
      file: readable ? { id: voice.file_id, mimetype: voice.mime_type || 'audio/ogg', maxBytes: MAX_VOICE_BYTES } : null
    };
  }

  if (Array.isArray(message.photo) && message.photo.length) {
    // Sizes come smallest first; take the largest that is still cheap to fetch.
    const photo = [...message.photo].reverse().find((p) => Number(p.file_size || 0) <= MAX_IMAGE_BYTES);
    return {
      ...withCaption('[Image]'),
      kind: 'image',
      file: photo ? { id: photo.file_id, mimetype: 'image/jpeg', maxBytes: MAX_IMAGE_BYTES } : null
    };
  }

  const found = LABELS.find(([field]) => message[field]);
  if (found) return withCaption(found[1]);

  const text = String(message.text || '').trim();
  return text ? { content: text, kind: null, caption: '', durationSec: 0, file: null } : null;
}

// "/lunch@my_bot 30m" → { name: 'lunch', args: '30m', text: '/lunch 30m' }.
// null when it is not a command; { other: true } when it names another bot.
export function parseCommand(text, botUsername = '') {
  const match = /^\/([A-Za-z0-9_]*)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/.exec(String(text || '').trim());
  if (!match) return null;
  const [, name, bot, args = ''] = match;
  if (bot && botUsername && bot.toLowerCase() !== botUsername.toLowerCase()) return { other: true };
  return { name: name.toLowerCase(), args: args.trim(), text: `/${name}${args ? ` ${args.trim()}` : ''}` };
}

export function senderName(from = {}) {
  return [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || from.username || null;
}

// Telegram accepts only its own list of reactions.
const REACTIONS = { '❤️': '❤', '👋': '🤝', '👍': '👍', '😊': '😁' };
export const telegramReaction = (emoji) => REACTIONS[emoji] || '👍';
