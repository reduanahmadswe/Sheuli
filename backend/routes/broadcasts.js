// Broadcasts: send one message to many contacts (broadcast.js).
import { Router } from 'express';
import {
  listBroadcasts,
  getBroadcast,
  createBroadcast,
  cancelBroadcast,
  audienceCounts,
  broadcastSettings,
  saveBroadcastSettings,
  sentInLastDay,
  listOptedOut,
  setOptOut,
  messageFor,
  MAX_TEXT
} from '../broadcast.js';
import { platformConnected } from '../platforms/registry.js';
import { businessOnly } from './shared.js';

const router = Router();
router.use(businessOnly);
const days = (value) => (Number(value) > 0 ? Math.min(3650, Math.floor(Number(value))) : 0);

router.get('/', (req, res) => {
  res.json({
    broadcasts: listBroadcasts(30),
    audience: audienceCounts(days(req.query.days)),
    settings: broadcastSettings(),
    sentToday: sentInLastDay(),
    maxText: MAX_TEXT,
    connected: Object.fromEntries(['whatsapp', 'telegram', 'messenger', 'instagram'].map((p) => [p, platformConnected(p)]))
  });
});

// What one contact would receive, for the preview.
router.post('/preview', (req, res) => {
  res.json({ text: messageFor(String(req.body?.text || '').slice(0, MAX_TEXT), { name: String(req.body?.name || '') }) });
});

router.post('/', (req, res) => {
  const result = createBroadcast({ text: req.body?.text, platform: String(req.body?.platform || 'all'), days: days(req.body?.days) });
  if (result.error) return res.status(400).json({ error: result.error });
  return res.status(201).json(result);
});

router.put('/settings', (req, res) => {
  const result = saveBroadcastSettings(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });
  return res.json(result);
});

router.get('/opted-out', (req, res) => res.json({ contacts: listOptedOut() }));

router.post('/opt-out', (req, res) => {
  const contact = setOptOut(String(req.body?.contactId || ''), Boolean(req.body?.optedOut));
  if (!contact) return res.status(404).json({ error: 'Contact not found' });
  req.app.get('io')?.emit('broadcast:updated', {});
  return res.json({ ok: true, optedOut: Boolean(contact.opted_out_at) });
});

router.get('/:id', (req, res) => {
  const broadcast = getBroadcast(Number(req.params.id));
  if (!broadcast) return res.status(404).json({ error: 'Broadcast not found' });
  return res.json({ broadcast });
});

router.post('/:id/cancel', (req, res) => {
  const result = cancelBroadcast(Number(req.params.id));
  if (result.error) return res.status(400).json({ error: result.error });
  return res.json(result);
});

export default router;
