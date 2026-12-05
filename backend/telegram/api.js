// The part of the Telegram Bot API Sheuli uses, over fetch. The token is part
// of every request address, so errors carry Telegram's own words or a fixed
// text — never the address.
export const API_BASE = 'https://api.telegram.org';
const MAX_TEXT = 4000; // Telegram's limit is 4096
const REQUEST_TIMEOUT_MS = 20000;

export const TOKEN_RE = /^\d{5,16}:[A-Za-z0-9_-]{30,64}$/;

export class TelegramError extends Error {
  constructor(message, { code = 0, retryAfter = 0 } = {}) {
    super(message);
    this.name = 'TelegramError';
    this.code = code; // Telegram's error_code; 0 = could not reach Telegram
    this.retryAfter = retryAfter;
  }
}

export function splitText(text, max = MAX_TEXT) {
  const parts = [];
  let rest = String(text);
  while (rest.length > max) {
    const cut = rest.lastIndexOf('\n', max);
    const at = cut > max / 2 ? cut : max;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n/, '');
  }
  if (rest) parts.push(rest);
  return parts;
}

export function createTelegramApi(token, { fetchImpl = fetch, base = API_BASE } = {}) {
  const clean = (text) => String(text || '').split(token).join('***').slice(0, 300);

  async function request(url, options, { signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    const timer = setTimeout(abort, timeoutMs);
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      return await fetchImpl(url, { ...options, redirect: 'error', signal: timeout.signal });
    } catch {
      throw new TelegramError('Could not reach Telegram.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function call(method, params = {}, options = {}) {
    const form = params instanceof FormData;
    const response = await request(
      `${base}/bot${token}/${method}`,
      {
        method: 'POST',
        headers: form ? undefined : { 'Content-Type': 'application/json' },
        body: form ? params : JSON.stringify(params)
      },
      options
    );
    let data;
    try {
      data = await response.json();
    } catch {
      throw new TelegramError('Telegram sent an unreadable answer.', { code: response.status });
    }
    if (!data?.ok) {
      throw new TelegramError(clean(data?.description) || 'Telegram refused the request.', {
        code: data?.error_code || response.status,
        retryAfter: Number(data?.parameters?.retry_after) || 0
      });
    }
    return data.result;
  }

  return {
    getMe: () => call('getMe'),
    // Long polling and a webhook cannot both be on.
    deleteWebhook: () => call('deleteWebhook', { drop_pending_updates: false }),
    setMyCommands: (commands, scope) => call('setMyCommands', scope ? { commands, scope } : { commands }),
    getUpdates: ({ offset, timeout, signal }) =>
      call('getUpdates', { offset, timeout, allowed_updates: ['message'] }, { signal, timeoutMs: (timeout + 15) * 1000 }),
    async sendMessage(chatId, text) {
      for (const part of splitText(text)) {
        await call('sendMessage', { chat_id: chatId, text: part, link_preview_options: { is_disabled: true } });
      }
    },
    sendChatAction: (chatId, action) => call('sendChatAction', { chat_id: chatId, action }),
    setMessageReaction: (chatId, messageId, emoji) =>
      call('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: [{ type: 'emoji', emoji }] }),
    sendVoice(chatId, { base64, mimetype }) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      form.set('voice', new Blob([Buffer.from(base64, 'base64')], { type: mimetype.split(';')[0] }), 'reply.ogg');
      return call('sendVoice', form, { timeoutMs: 60000 });
    },
    sendMedia(chatId, { base64, mimetype, kind, filename, caption }) {
      const voice = kind === 'audio' && mimetype === 'audio/ogg';
      const [method, field] = voice
        ? ['sendVoice', 'voice']
        : { image: ['sendPhoto', 'photo'], audio: ['sendAudio', 'audio'] }[kind] || ['sendDocument', 'document'];
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) form.set('caption', caption.slice(0, 1000));
      form.set(field, new Blob([Buffer.from(base64, 'base64')], { type: mimetype }), filename);
      return call(method, form, { timeoutMs: 60000 });
    },
    // Resolves to base64, or null when the file is larger than maxBytes.
    async downloadFile(fileId, maxBytes) {
      const file = await call('getFile', { file_id: fileId });
      if (!file?.file_path || Number(file.file_size) > maxBytes) return null;
      const response = await request(`${base}/file/bot${token}/${file.file_path}`, { method: 'GET' }, { timeoutMs: 60000 });
      if (!response.ok) throw new TelegramError('The file could not be downloaded.', { code: response.status });
      const bytes = Buffer.from(await response.arrayBuffer());
      return bytes.length > maxBytes ? null : bytes.toString('base64');
    }
  };
}
