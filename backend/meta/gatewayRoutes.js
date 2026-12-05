// Meta on the gateway: the one webhook every page and Instagram account
// sends to, and "Connect Facebook Page" (Facebook Login for Business).
// Events go to the bot of the user who owns the page.
import crypto from 'node:crypto';
import express from 'express';
import { encryptSecret, decryptSecret } from '../secrets.js';
import { listMetaPages, getMetaPage, getMetaPageByInstagram, saveMetaPage, deleteMetaPage } from '../master.js';
import { createGraph, metaConfig, metaReady, validSignature, readWebhook, DIALOG_URL } from './graph.js';

const STATE_TTL_MS = 10 * 60 * 1000;

function safeEqual(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// META_PAGE_ACCESS_TOKEN (+ META_PAGE_OWNER_EMAIL): one page connected from the
// server's environment instead of through "Connect Facebook Page".
export async function connectEnvPage({ env = process.env, graph = createGraph(), getUserByEmail, log }) {
  const token = String(env.META_PAGE_ACCESS_TOKEN || '').trim();
  const email = String(env.META_PAGE_OWNER_EMAIL || '').trim().toLowerCase();
  if (!token) return null;
  if (!email) {
    log.warn('META_PAGE_ACCESS_TOKEN is set without META_PAGE_OWNER_EMAIL; it is not used');
    return null;
  }
  const user = getUserByEmail(email);
  if (!user) {
    log.warn('META_PAGE_OWNER_EMAIL does not match an account; the page token is not used');
    return null;
  }
  const page = await graph.get('me', { token, query: { fields: 'id,name,instagram_business_account{id,username}' } });
  const owner = getMetaPage(page.id);
  if (owner && owner.user_id !== user.id) {
    log.warn({ pageId: page.id }, 'The env page is already connected to another account; left as it is');
    return null;
  }
  await graph.subscribePage(page.id, token);
  saveMetaPage({
    pageId: page.id,
    userId: user.id,
    pageName: page.name || '',
    igId: page.instagram_business_account?.id || null,
    igUsername: page.instagram_business_account?.username || '',
    pageToken: encryptSecret(token, env)
  });
  log.info({ pageId: page.id, userId: user.id }, 'Page from META_PAGE_ACCESS_TOKEN connected');
  return page.id;
}
const PERMISSIONS = [
  'pages_show_list',
  'pages_messaging',
  'pages_manage_metadata',
  'pages_read_engagement',
  'business_management',
  'instagram_basic',
  'instagram_manage_messages',
  // Comment replies and moderation (comments.js).
  'pages_manage_engagement',
  'pages_read_user_content',
  'instagram_manage_comments'
];

// state = userId.expiry.hmac, so the callback knows who started the login.
export function signState(userId, secret, now = Date.now()) {
  const body = `${userId}.${now + STATE_TTL_MS}.${crypto.randomBytes(8).toString('hex')}`;
  const mac = crypto.createHmac('sha256', secret).update(body).digest('hex').slice(0, 32);
  return `${body}.${mac}`;
}

export function readState(state, secret, now = Date.now()) {
  const parts = String(state || '').split('.');
  if (parts.length !== 4) return null;
  const [userId, expires, nonce, mac] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${userId}.${expires}.${nonce}`).digest('hex').slice(0, 32);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(expires) < now) return null;
  return Number(userId) || null;
}

export function mountMeta(app, { requireUser, currentUser, canHaveBot, sendToBot, publicUrl, stateSecret, log, env = process.env, graph = createGraph() }) {
  const config = () => metaConfig(env);
  const redirectUri = (req) => `${publicUrl(req)}/meta/callback`;
  const backToSettings = (res, result) => res.redirect(`/account?open=meta&meta=${encodeURIComponent(result)}`);

  const WEBHOOK_PATHS = ['/api/webhooks/messenger', '/api/meta/webhook'];

  // Meta checks the webhook once with the verify token.
  app.get(WEBHOOK_PATHS, (req, res) => {
    const { verifyToken } = config();
    if (verifyToken && req.query['hub.mode'] === 'subscribe' && safeEqual(req.query['hub.verify_token'], verifyToken)) {
      log.info('Meta webhook verified');
      return res.type('text/plain').send(String(req.query['hub.challenge'] || '').slice(0, 200));
    }
    log.warn({ mode: req.query['hub.mode'] }, 'Meta webhook verification refused');
    return res.sendStatus(403);
  });

  // Every message for every connected page arrives here.
  app.post(WEBHOOK_PATHS, express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    if (!validSignature(req.body, req.get('x-hub-signature-256'), config().appSecret)) {
      log.warn('Meta webhook with a missing or wrong signature refused');
      return res.sendStatus(403);
    }
    // Answer at once; Meta retries slow webhooks.
    res.sendStatus(200);
    let body;
    try {
      body = JSON.parse(req.body.toString('utf8'));
    } catch {
      return;
    }
    const events = readWebhook(body);
    log.info({ object: body?.object, events: events.length }, 'Meta webhook delivery');
    const byUser = new Map();
    for (const event of events) {
      const page = event.platform === 'instagram' ? getMetaPageByInstagram(event.accountId) : getMetaPage(event.accountId);
      if (!page) {
        log.debug({ platform: event.platform, accountId: event.accountId }, 'Meta event for a page nobody connected');
        continue;
      }
      if (!byUser.has(page.user_id)) byUser.set(page.user_id, []);
      byUser.get(page.user_id).push(event);
    }
    for (const [userId, events] of byUser) {
      sendToBot(userId, 'POST', '/api/meta-internal/events', { events }).catch((err) =>
        log.warn({ userId, err: err?.message || String(err) }, 'Could not hand Meta events to the bot')
      );
    }
  });

  // What the dashboard shows.
  app.get('/api/meta', requireUser, (req, res) => {
    const { loginConfigId } = config();
    res.json({
      available: metaReady(env) && Boolean(loginConfigId),
      pages: listMetaPages(req.user.id).map((p) => ({
        id: p.page_id,
        name: p.page_name,
        instagram: p.ig_id ? { id: p.ig_id, username: p.ig_username } : null,
        connectedAt: p.connected_at
      }))
    });
  });

  // The "Connect Facebook Page" button links here.
  app.get('/api/meta/connect', (req, res) => {
    const user = currentUser(req);
    if (!user) return res.redirect('/login');
    const { appId, loginConfigId } = config();
    if (!metaReady(env) || !loginConfigId || !canHaveBot(user)) return backToSettings(res, 'unavailable');
    if (user.account_type && user.account_type !== 'business') return backToSettings(res, 'business-only');
    const url = new URL(DIALOG_URL);
    url.searchParams.set('client_id', appId);
    url.searchParams.set('redirect_uri', redirectUri(req));
    url.searchParams.set('config_id', loginConfigId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('state', signState(user.id, stateSecret));
    res.redirect(url.toString());
  });

  // Facebook sends the person back here after they pick their pages.
  app.get('/meta/callback', async (req, res) => {
    const user = currentUser(req);
    const userId = readState(req.query.state, stateSecret);
    if (!user || !userId || user.id !== userId) return backToSettings(res, 'expired');
    if (req.query.error || !req.query.code) return backToSettings(res, 'cancelled');
    const { appId, appSecret } = config();
    try {
      const userToken = await graph.exchangeCode({ appId, appSecret, redirectUri: redirectUri(req), code: String(req.query.code) });
      const pages = await graph.listPages(userToken);
      if (!pages.length) return backToSettings(res, 'no-pages');
      let connected = 0;
      let taken = 0;
      for (const page of pages) {
        const owner = getMetaPage(page.id);
        // One page answers for one Sheuli account only.
        if (owner && owner.user_id !== user.id) {
          taken += 1;
          continue;
        }
        await graph.subscribePage(page.id, page.token);
        saveMetaPage({
          pageId: page.id,
          userId: user.id,
          pageName: page.name,
          igId: page.igId,
          igUsername: page.igUsername,
          pageToken: encryptSecret(page.token, env)
        });
        connected += 1;
      }
      log.info({ userId: user.id, connected, taken }, 'Meta pages connected');
      return backToSettings(res, connected ? 'connected' : 'taken');
    } catch (err) {
      log.warn({ userId: user.id, err: err?.message || String(err) }, 'Meta connect failed');
      return backToSettings(res, 'failed');
    }
  });

  app.delete('/api/meta/pages/:pageId', requireUser, async (req, res) => {
    const page = getMetaPage(req.params.pageId);
    if (!page || page.user_id !== req.user.id) return res.status(404).json({ error: 'Page not found' });
    const token = decryptSecret(page.page_token, env);
    if (token) {
      await graph.unsubscribePage(page.page_id, token).catch((err) => log.debug({ err: err?.message }, 'Unsubscribe failed'));
    }
    deleteMetaPage(req.user.id, page.page_id);
    res.json({ ok: true });
  });
}

// Every permission the login configuration in Meta must include.
export const META_PERMISSIONS = PERMISSIONS;
