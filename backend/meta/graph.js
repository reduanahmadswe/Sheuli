// The part of Meta's Graph API Sheuli uses (Facebook Pages and Instagram
// messaging), plus the pure helpers for webhooks. Tokens travel as a query
// parameter, so errors carry Meta's own words or a fixed text, never the URL.
import crypto from 'node:crypto';

export const GRAPH_VERSION = 'v21.0';
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;
export const DIALOG_URL = `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`;
const MAX_TEXT = 1900; // Messenger allows 2000 characters, Instagram 1000 bytes-ish
const REQUEST_TIMEOUT_MS = 20000;

export class MetaError extends Error {
  constructor(message, { code = 0, status = 0 } = {}) {
    super(message);
    this.name = 'MetaError';
    this.code = code; // Meta's error code; 0 = could not reach Meta
    this.status = status;
  }
}

export const metaConfig = (env = process.env) => ({
  appId: env.META_APP_ID || '',
  appSecret: env.META_APP_SECRET || '',
  verifyToken: env.META_VERIFY_TOKEN || '',
  loginConfigId: env.META_LOGIN_CONFIG_ID || ''
});

export const metaReady = (env = process.env) => {
  const c = metaConfig(env);
  return Boolean(c.appId && c.appSecret && c.verifyToken);
};

// `fetchImpl` is swappable for tests.
export function createGraph({ fetchImpl = (...a) => fetch(...a), base = process.env.META_GRAPH_BASE || GRAPH_BASE } = {}) {
  async function call(method, pathname, { token, query = {}, body, form } = {}) {
    const url = new URL(`${base}/${pathname.replace(/^\//, '')}`);
    for (const [k, v] of Object.entries({ ...query, ...(token ? { access_token: token } : {}) })) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: form || (body ? JSON.stringify(body) : undefined),
        signal: AbortSignal.timeout(form ? 3 * REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS)
      });
    } catch {
      throw new MetaError('Could not reach Meta. Try again in a moment.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const e = data.error || {};
      throw new MetaError(e.message || `Meta answered ${res.status}`, { code: e.code || 0, status: res.status });
    }
    return data;
  }

  return {
    call,
    get: (p, opts) => call('GET', p, opts),
    post: (p, opts) => call('POST', p, opts),
    del: (p, opts) => call('DELETE', p, opts),

    // Login: code → short-lived user token → long-lived user token. Page tokens
    // read with a long-lived user token do not expire.
    async exchangeCode({ appId, appSecret, redirectUri, code }) {
      const short = await call('GET', 'oauth/access_token', {
        query: { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }
      });
      const long = await call('GET', 'oauth/access_token', {
        query: { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token }
      });
      return long.access_token || short.access_token;
    },

    async listPages(userToken) {
      const data = await call('GET', 'me/accounts', {
        token: userToken,
        query: { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: 100 }
      });
      return (data.data || [])
        .filter((p) => p.id && p.access_token)
        .map((p) => ({
          id: String(p.id),
          name: p.name || '',
          token: p.access_token,
          igId: p.instagram_business_account?.id ? String(p.instagram_business_account.id) : null,
          igUsername: p.instagram_business_account?.username || ''
        }));
    },

    // 'feed' (comments) needs permissions an app may not have yet; messages
    // must keep working without them.
    async subscribePage(pageId, pageToken) {
      const subscribe = (fields) => call('POST', `${pageId}/subscribed_apps`, { token: pageToken, query: { subscribed_fields: fields } });
      try {
        return await subscribe('messages,messaging_postbacks,feed');
      } catch {
        return subscribe('messages,messaging_postbacks');
      }
    },

    // Comments. Hiding can be undone in Meta; nothing is deleted.
    hideComment: (commentId, pageToken, platform) =>
      call('POST', commentId, { token: pageToken, query: platform === 'instagram' ? { hide: true } : { is_hidden: true } }),

    replyToComment: (commentId, pageToken, platform, message) =>
      call('POST', `${commentId}/${platform === 'instagram' ? 'replies' : 'comments'}`, { token: pageToken, body: { message } }),

    privateReply: (pageId, pageToken, commentId, text) =>
      call('POST', `${pageId}/messages`, { token: pageToken, body: { recipient: { comment_id: commentId }, message: { text } } }),

    unsubscribePage: (pageId, pageToken) => call('DELETE', `${pageId}/subscribed_apps`, { token: pageToken }),

    // Messenger and Instagram both send through the page with its token.
    async sendText(pageId, pageToken, recipientId, text) {
      for (const part of splitText(text)) {
        await call('POST', `${pageId}/messages`, {
          token: pageToken,
          body: { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { text: part } }
        });
      }
    },

    sendAttachment(pageId, pageToken, recipientId, { base64, mimetype, kind, filename }) {
      const form = new FormData();
      form.set('recipient', JSON.stringify({ id: recipientId }));
      form.set('messaging_type', 'RESPONSE');
      form.set('message', JSON.stringify({ attachment: { type: kind === 'document' ? 'file' : kind, payload: {} } }));
      form.set('filedata', new Blob([Buffer.from(base64, 'base64')], { type: mimetype }), filename);
      return call('POST', `${pageId}/messages`, { token: pageToken, form });
    },

    senderAction: (pageId, pageToken, recipientId, action) =>
      call('POST', `${pageId}/messages`, { token: pageToken, body: { recipient: { id: recipientId }, sender_action: action } }),

    // Best effort: the person's name, or null.
    async profileName(id, pageToken, platform) {
      try {
        const fields = platform === 'instagram' ? 'name,username' : 'first_name,last_name';
        const p = await call('GET', id, { token: pageToken, query: { fields } });
        return platform === 'instagram' ? p.name || (p.username ? `@${p.username}` : null) : [p.first_name, p.last_name].filter(Boolean).join(' ') || null;
      } catch {
        return null;
      }
    },

    async download(url, maxBytes) {
      let res;
      try {
        res = await fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      } catch {
        return null;
      }
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) return null;
      return { data: buf.toString('base64'), mimetype: res.headers.get('content-type') || 'application/octet-stream' };
    }
  };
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

// X-Hub-Signature-256: "sha256=" + HMAC of the raw body with the app secret.
export function validSignature(rawBody, header, appSecret) {
  if (!appSecret || !header || !Buffer.isBuffer(rawBody)) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(String(header));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Webhook body → [{ platform, accountId, senderId, mid, timestamp, echo, text, attachments }].
// accountId is the page id (Messenger) or the Instagram account id.
export function readWebhook(body = {}) {
  const platform = body.object === 'page' ? 'messenger' : body.object === 'instagram' ? 'instagram' : null;
  if (!platform) return [];
  const events = [];
  for (const entry of body.entry || []) {
    for (const m of entry.messaging || []) {
      const message = m.message;
      const postback = m.postback;
      if (!message && !postback) continue;
      events.push({
        platform,
        accountId: String(entry.id),
        senderId: String(m.sender?.id || ''),
        mid: message?.mid || postback?.mid || null,
        timestamp: Number(m.timestamp) || Date.now(),
        echo: Boolean(message?.is_echo),
        deleted: Boolean(message?.is_deleted),
        text: String(message?.text || postback?.title || '').trim(),
        attachments: (message?.attachments || []).map((a) => ({ type: a.type, url: a.payload?.url || null }))
      });
    }
    for (const change of entry.changes || []) {
      const comment = readComment(platform, entry, change);
      if (comment) events.push(comment);
    }
  }
  return events.filter((e) => e.senderId);
}

// A new comment on a Facebook post ("feed") or on Instagram media ("comments").
function readComment(platform, entry, change) {
  const v = change?.value || {};
  const facebook = platform === 'messenger';
  if (facebook ? change.field !== 'feed' || v.item !== 'comment' || v.verb !== 'add' : change.field !== 'comments') return null;
  const seconds = Number(facebook ? v.created_time : entry.time);
  return {
    type: 'comment',
    platform,
    accountId: String(entry.id),
    senderId: String(v.from?.id || ''),
    senderName: String(v.from?.name || v.from?.username || ''),
    commentId: String((facebook ? v.comment_id : v.id) || ''),
    postId: String((facebook ? v.post_id : v.media?.id) || ''),
    isReply: facebook ? Boolean(v.parent_id && v.parent_id !== v.post_id) : Boolean(v.parent_id),
    timestamp: seconds ? seconds * (seconds < 1e12 ? 1000 : 1) : Date.now(),
    text: String((facebook ? v.message : v.text) || '').trim()
  };
}

// Same shape the Telegram reader returns: { content, kind, caption, file } or null.
const LABELS = { video: '[Video]', file: '[Document]', location: '[Location]', fallback: '[Link]', share: '[Link]', story_mention: '[Story mention]', reel: '[Video]', ig_reel: '[Video]', sticker: '[Sticker]' };
export function describeMetaMessage(event) {
  const caption = event.text || '';
  const first = event.attachments?.[0];
  if (first?.type === 'audio') {
    return { content: '[Voice Note Received]', kind: 'voice', caption, durationSec: 0, file: first.url ? { url: first.url, maxBytes: 10 * 1024 * 1024 } : null };
  }
  if (first?.type === 'image') {
    return { content: ['[Image]', caption].filter(Boolean).join(' '), kind: 'image', caption, durationSec: 0, file: first.url ? { url: first.url, maxBytes: 5 * 1024 * 1024 } : null };
  }
  if (first) return { content: [LABELS[first.type] || '[Attachment]', caption].filter(Boolean).join(' '), kind: null, caption, durationSec: 0, file: null };
  return caption ? { content: caption, kind: null, caption: '', durationSec: 0, file: null } : null;
}
