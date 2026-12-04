// The gateway hands this bot the Messenger and Instagram events for its own
// pages. Only the gateway can reach it: the gateway never forwards a browser
// request to /api/meta-internal (see gateway.js#forward).
import { Router } from 'express';
import { receiveMetaEvents, metaStatus } from '../meta/service.js';

const router = Router();

router.post('/events', (req, res) => {
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 200) : [];
  res.json({ accepted: receiveMetaEvents(events) });
});

router.get('/status', (req, res) => res.json(metaStatus()));

export default router;
