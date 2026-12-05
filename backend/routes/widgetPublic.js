// What the widget on a customer's website talks to. No login: the widget id and
// the allowed domains decide who is served. A message is only accepted here; the
// widget reads the answer (and anything the owner writes) from the history.
import crypto from 'node:crypto';
import { Router } from 'express';
import config from '../config.js';
import { replyVoice } from '../account.js';
import { getWidgetConfig, getAllSettings, getRecentConversation, contactHasMedia } from '../db.js';
import { mediaPath } from '../media.js';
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

router.post('/message/:widgetId', widget, async (req, res) => {
  const { message, visitorId } = req.body || {};
  const text = typeof message === 'string' ? message.trim().slice(0, 2000) : '';
  if (!text) return res.status(400).json({ error: 'Message is required.' });
  if (!VISITOR_RE.test(String(visitorId || ''))) return res.status(400).json({ error: 'Invalid visitor ID.' });
  if (perVisitor(visitorId) || perWidget(req.widget.widget_id)) return res.status(429).json({ error: 'Too many messages. Wait a minute.' });
  try {
    const tag = crypto.createHash('sha256').update(visitorId).digest('hex').slice(0, 4).toUpperCase();
    await receiveMessage({ chatId: widgetContactId(req.widget.widget_id, visitorId), contactName: `Website visitor ${tag}`, content: text });
    return res.json({ ok: true });
  } catch (err) {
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
        r.media && r.direction === 'out'
          ? { direction: r.direction, body: r.body.replace(/^\[(?:Photo|Voice message)(?:: )?/, '').replace(/\]$/, ''), media: r.media }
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
  return res.sendFile(found, { dotfiles: 'allow' });
});

export default router;
