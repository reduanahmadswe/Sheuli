import { Router } from 'express';
import { getWidgetConfig, getAllSettings, getRecentConversation } from '../db.js';
import { widgetContactId } from '../platforms/ids.js';
import { receiveMessage } from '../pipeline.js';
import logger from '../logger.js';

const router = Router();

function checkOrigin(req, cfg) {
  const origin = req.get('origin') || req.get('referer') || '';
  if (!origin) return true;
  const allowed = cfg.domains.split(',').map((d) => d.trim().toLowerCase());
  if (allowed.includes('*') || allowed.includes('localhost')) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return allowed.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

router.get('/config/:widgetId', (req, res) => {
  const cfg = getWidgetConfig();
  if (!cfg || cfg.widget_id !== req.params.widgetId || !cfg.enabled) {
    return res.status(404).json({ error: 'Widget not found.' });
  }
  if (!checkOrigin(req, cfg)) {
    return res.status(403).json({ error: 'Domain not allowed.' });
  }
  const settings = getAllSettings();
  res.json({
    name: cfg.name,
    assistantName: settings.assistantName,
    color: cfg.color,
    greeting: cfg.greeting || `${settings.assistantName || 'Sheuli'} এখানে! কিভাবে সাহায্য করতে পারি?`
  });
});

router.post('/message/:widgetId', async (req, res) => {
  const cfg = getWidgetConfig();
  if (!cfg || cfg.widget_id !== req.params.widgetId || !cfg.enabled) {
    return res.status(404).json({ error: 'Widget not found.' });
  }
  if (!checkOrigin(req, cfg)) {
    return res.status(403).json({ error: 'Domain not allowed.' });
  }

  const { message, visitorId } = req.body || {};
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message is required.' });
  }
  if (!visitorId || typeof visitorId !== 'string') {
    return res.status(400).json({ error: 'Visitor ID is required.' });
  }
  const cleanVisitorId = visitorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  if (cleanVisitorId.length < 8) {
    return res.status(400).json({ error: 'Invalid visitor ID.' });
  }

  const contactId = widgetContactId(cfg.widget_id, cleanVisitorId);
  const text = message.trim().slice(0, 2000);

  try {
    const reply = await new Promise((resolve) => {
      let replied = false;
      const timeout = setTimeout(() => {
        if (!replied) {
          replied = true;
          resolve(null);
        }
      }, 30000);

      receiveMessage({
        chatId: contactId,
        contactName: `Website visitor`,
        content: text,
        extra: { widgetReply: (replyText) => {
          if (!replied) {
            replied = true;
            clearTimeout(timeout);
            resolve(replyText);
          }
        }}
      }).catch((err) => {
        logger.error({ err: err.message }, 'Widget message processing failed');
        if (!replied) {
          replied = true;
          clearTimeout(timeout);
          resolve(null);
        }
      });
    });

    res.json({ reply: reply || null });
  } catch (err) {
    logger.error({ err: err.message }, 'Widget chat error');
    res.status(500).json({ error: 'Could not process message.' });
  }
});

router.get('/history/:widgetId/:visitorId', (req, res) => {
  const cfg = getWidgetConfig();
  if (!cfg || cfg.widget_id !== req.params.widgetId || !cfg.enabled) {
    return res.status(404).json({ error: 'Widget not found.' });
  }
  if (!checkOrigin(req, cfg)) {
    return res.status(403).json({ error: 'Domain not allowed.' });
  }
  const cleanVisitorId = (req.params.visitorId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  if (cleanVisitorId.length < 8) return res.json({ messages: [] });
  const contactId = widgetContactId(cfg.widget_id, cleanVisitorId);
  const rows = getRecentConversation(contactId, 20);
  const messages = rows.map((r) => ({
    direction: r.direction,
    body: r.body,
    createdAt: r.created_at
  }));
  res.json({ messages });
});

export default router;
