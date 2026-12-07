// What the widget on a customer's website talks to. No login: the widget id and
// the allowed domains decide who is served. A message is only accepted here; the
// widget reads the answer (and anything the owner writes) from the history.
import crypto from 'node:crypto';
import { Router, json } from 'express';
import config from '../config.js';
import { replyVoice, accountProfile } from '../account.js';
import { getWidgetConfig, getAllSettings, getRecentConversation, contactHasMedia } from '../db.js';
import { MAX_MEDIA_BYTES, mediaPath, saveMedia } from '../media.js';
import { CatalogError, imageType } from '../sheetParse.js';
import { widgetContactId } from '../platforms/ids.js';
import { receiveMessage } from '../pipeline.js';
import { createLimiter } from '../security.js';
import logger from '../logger.js';

const router = Router();
// Every message can cost points, so one visitor and the whole widget are capped.
const perVisitor = createLimiter(8, 60_000);
const perWidget = createLimiter(40, 60_000);
const VISITOR_RE = /^[a-zA-Z0-9_-]{16,40}$/;

export function originAllowed(origin, domains, ownHost = '') {
  let host;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (ownHost && host === ownHost.toLowerCase()) return true;
  return String(domains)
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/:\d+$/, ''))
    .filter(Boolean)
    .some((d) => d === '*' || host === d || host.endsWith(`.${d}`));
}

function widget(req, res, next) {
  const cfg = getWidgetConfig();
  if (!cfg || cfg.widget_id !== req.params.widgetId || !cfg.enabled) return res.status(404).json({ error: 'Widget not found.' });
  const ownHost = config.tenantMode ? String(req.get('x-forwarded-host') || '').split(':')[0] : req.hostname;
  if (!originAllowed(req.get('origin') || req.get('referer') || '', cfg.domains, ownHost)) {
    return res.status(403).json({ error: 'Domain not allowed.' });
  }
  req.widget = cfg;
  return next();
}

const escape = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The public chat page behind /c/<slug> (business accounts).
router.get('/page', (req, res) => {
  const { business } = accountProfile();
  const cfg = getWidgetConfig();
  if (!business) return res.status(404).type('text/plain').send('Not found');
  const open = cfg?.enabled;
  const about = [business.description, business.address, business.phone].filter(Boolean);
  return res.type('html').send(`<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(business.name)}</title><meta name="description" content="${escape(business.description || business.name)}">
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,"Noto Sans Bengali",sans-serif}main{max-width:32rem;padding:2rem 1.25rem 6rem;text-align:center}p{white-space:pre-line;color:#475569}</style></head>
<body><main><h1>${escape(business.name)}</h1>${about.map((t) => `<p>${escape(t)}</p>`).join('')}
<p>${open ? 'নিচের চ্যাট বাটনে মেসেজ করুন।' : 'চ্যাট এখন বন্ধ আছে।'}</p></main>
${open ? `<script src="/widget/loader.js" data-widget-id="${escape(cfg.widget_id)}" data-open="1" async></script>` : ''}</body></html>`);
});

router.get('/config/:widgetId', widget, (req, res) => {
  const settings = getAllSettings();
  const voice = replyVoice(settings);
  res.json({
    name: req.widget.name,
    assistantName: settings.assistantName,
    color: req.widget.color,
    greeting:
      req.widget.greeting ||
      (voice.isBusiness
        ? `${voice.owner}-এ স্বাগতম! কোন পণ্য বা সার্ভিস খুঁজছেন?`
        : `${settings.assistantName} এখানে! কিভাবে সাহায্য করতে পারি?`)
  });
});

const readMessage = json({ limit: Math.ceil(MAX_MEDIA_BYTES / 3) * 4 + 16 * 1024 });
router.post('/message/:widgetId', widget, (req, res, next) => {
  readMessage(req, res, (err) => err
    ? res.status(err.status === 413 ? 413 : 400).json({ error: 'Invalid message or photo is too large.' })
    : next());
}, async (req, res) => {
  const { message, visitorId, image } = req.body || {};
  const text = typeof message === 'string' ? message.trim().slice(0, 2000) : '';
  if (!text && image == null) return res.status(400).json({ error: 'Message or photo is required.' });
  if (typeof visitorId !== 'string' || !VISITOR_RE.test(visitorId)) return res.status(400).json({ error: 'Invalid visitor ID.' });
  if (perVisitor(visitorId) || perWidget(req.widget.widget_id)) return res.status(429).json({ error: 'Too many messages. Wait a minute.' });
  try {
    const tag = crypto.createHash('sha256').update(visitorId).digest('hex').slice(0, 4).toUpperCase();
    const job = { chatId: widgetContactId(req.widget.widget_id, visitorId), contactName: `Website visitor ${tag}`, content: text };
    if (image != null) {
      if (typeof image !== 'string') return res.status(400).json({ error: 'Invalid photo.' });
      const bytes = Buffer.from(image, 'base64');
      if (bytes.length > MAX_MEDIA_BYTES) return res.status(413).json({ error: 'The photo must be 4 MB or smaller.' });
      if (!imageType(bytes)) return res.status(415).json({ error: 'Use a JPG, PNG or WebP photo.' });
      const { file, mimetype } = saveMedia(bytes);
      Object.assign(job, {
        content: text ? `[Image] ${text}` : '[Image]',
        kind: 'image',
        caption: text,
        mediaFile: file,
        loadMedia: async () => ({ data: bytes.toString('base64'), mimetype })
      });
    }
    await receiveMessage(job);
    return res.json({ ok: true });
  } catch (err) {
    if (err instanceof CatalogError) return res.status(err.status || 400).json({ error: err.message });
    logger.error({ err: err?.message || err }, 'Widget message processing failed');
    return res.status(500).json({ error: 'Could not process message.' });
  }
});

router.get('/history/:widgetId/:visitorId', widget, (req, res) => {
  if (!VISITOR_RE.test(req.params.visitorId)) return res.json({ messages: [] });
  const rows = getRecentConversation(widgetContactId(req.widget.widget_id, req.params.visitorId), 25);
  res.set('Cache-Control', 'no-store');
  return res.json({
    messages: rows
      .filter((r) => r.body)
      .map((r) =>
        r.media
          ? { direction: r.direction, body: r.direction === 'in'
              ? r.body.replace(/^\[Image(?:: [^\]]*)?\]\s*/, '')
              : r.body.replace(/^\[(?:Photo|Voice message)(?:: )?/, '').replace(/\]$/, ''), media: r.media }
          : { direction: r.direction, body: r.body }
      )
  });
});

// A picture or voice clip in this visitor's own chat. Pictures are loaded
// without an Origin header, so the long visitor id is what guards them.
router.get('/media/:widgetId/:visitorId/:file', (req, res) => {
  const cfg = getWidgetConfig();
  const { widgetId, visitorId, file } = req.params;
  if (!cfg || cfg.widget_id !== widgetId || !cfg.enabled || !VISITOR_RE.test(visitorId)) return res.status(404).end();
  const found = contactHasMedia(widgetContactId(widgetId, visitorId), file) && mediaPath(file);
  if (!found) return res.status(404).end();
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('Cache-Control', 'private, no-store');
  return res.sendFile(found, { dotfiles: 'allow' });
});

export default router;
