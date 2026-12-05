// Scheduled customer messages and the follow-up agent (followUp.js).
import { Router } from 'express';
import {
  followUpSettings,
  saveFollowUpSettings,
  followUpsInLastDay,
  recentFollowUps,
  listTemplates,
  saveTemplates,
  listScheduled,
  reachableContacts,
  scheduleMessage,
  cancelScheduled
} from '../followUp.js';
import { getAllSettings } from '../db.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
router.use(businessOnly);

const overview = () => ({
  settings: followUpSettings(),
  sentToday: followUpsInLastDay(),
  recent: recentFollowUps(),
  templates: listTemplates(),
  scheduled: listScheduled(),
  contacts: reachableContacts(),
  approvalMode: Boolean(getAllSettings().draftMode)
});

router.get('/', handle(() => overview()));
router.put('/settings', handle((req) => ({ settings: saveFollowUpSettings(req.body) })));
router.put('/templates', handle((req) => ({ templates: saveTemplates(req.body?.templates) })));
router.post('/scheduled', handle((req) => {
  scheduleMessage(req.body || {});
  return { scheduled: listScheduled() };
}));
router.post('/scheduled/:id/cancel', handle((req) => {
  cancelScheduled(Number(req.params.id));
  return { scheduled: listScheduled() };
}));

export default router;
