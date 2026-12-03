// The business's Gmail: listing new inbox mail, reading one message and sending
// a reply. Tokens come from the master DB (SaaS mode) and stay on the server.
import { getGmailConnection, updateGmailAccess } from '../master.js';
import { googleConfig, gmailApi, refreshAccessToken, GoogleError } from '../google.js';
import { encryptSecret, decryptSecret } from '../secrets.js';
import { CatalogError } from '../sheetParse.js';

export function createGmailService({ userId, env = process.env, now = () => new Date() }) {
  const connection = () => (userId ? getGmailConnection(userId) : null);
  const connected = () => Boolean(googleConfig(env).enabled && connection());

  async function accessToken(force = false) {
    const c = connection();
    if (!c) throw new CatalogError('Gmail is not connected.', 409);
    const current = decryptSecret(c.access_token, env);
    if (!force && current && c.expires_at > now().getTime() + 60_000) return current;
    const refresh = decryptSecret(c.refresh_token, env);
    if (!refresh) throw new CatalogError('Please connect Gmail again.', 409);
    const cfg = googleConfig(env);
    try {
      const tokens = await refreshAccessToken({ clientId: cfg.clientId, clientSecret: cfg.clientSecret, refreshToken: refresh });
      updateGmailAccess(userId, {
        accessToken: encryptSecret(tokens.access_token, env),
        expiresAt: now().getTime() + (Number(tokens.expires_in) || 3600) * 1000
      });
      return tokens.access_token;
    } catch (err) {
      if (err.code === 'invalid_grant') throw new CatalogError('Gmail access expired. Please connect it again.', 409);
      throw new CatalogError('Could not reach Gmail.', 502);
    }
  }

  async function call(method, path, options) {
    try {
      try {
        return await gmailApi(await accessToken(), method, path, options);
      } catch (err) {
        if (!(err instanceof GoogleError) || err.status !== 401) throw err;
        return await gmailApi(await accessToken(true), method, path, options);
      }
    } catch (err) {
      if (err instanceof CatalogError) throw err;
      if (err.status === 403) throw new CatalogError('Gmail refused the request. Check that the Gmail API is enabled and connect again.', 403);
      throw new CatalogError('Could not reach Gmail.', 502);
    }
  }

  // Ids of inbox mail received after `since` (milliseconds), oldest first.
  async function listNew(since) {
    const data = await call('GET', '/messages', { query: { q: `in:inbox -from:me after:${Math.floor(since / 1000)}`, maxResults: 50 } });
    return (data.messages || []).map((m) => String(m.id)).reverse();
  }

  const get = (id) => call('GET', `/messages/${encodeURIComponent(id)}`, { query: { format: 'full' } });

  const send = (mime, threadId) =>
    call('POST', '/messages/send', { body: { raw: Buffer.from(mime, 'utf8').toString('base64url'), ...(threadId ? { threadId } : {}) } });

  return { connection, connected, listNew, get, send };
}
