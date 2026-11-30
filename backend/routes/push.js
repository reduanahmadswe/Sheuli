import { Router } from 'express';
import { getVapidKeys, isAllowedEndpoint, notify } from '../push.js';
import { addPushSubscription, removePushSubscription, getLatestNotification } from '../db.js';

const router = Router();

router.get('/key', (req, res) => {
  res.json({ publicKey: getVapidKeys().publicKey });
});

router.post('/subscription', (req, res) => {
  const { endpoint } = req.body || {};
  if (!isAllowedEndpoint(endpoint)) return res.status(400).json({ error: 'This browser’s push service is not supported.' });
  addPushSubscription(endpoint);
  return res.json({ ok: true });
});

router.delete('/subscription', (req, res) => {
  removePushSubscription(String(req.body?.endpoint || ''));
  res.json({ ok: true });
});

router.get('/latest', (req, res) => {
  res.json(getLatestNotification());
});

router.post('/test', async (req, res) => {
  const devices = await notify('test');
  if (!devices) return res.status(400).json({ error: 'Turn notifications on first.' });
  return res.json({ ok: true, devices });
});

export default router;
