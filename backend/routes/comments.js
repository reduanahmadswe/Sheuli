// Comment replies and moderation on Facebook and Instagram (meta/comments.js).
import { Router } from 'express';
import { commentSettings, saveCommentSettings, listComments } from '../meta/comments.js';
import { metaStatus } from '../meta/service.js';
import { getAllSettings } from '../db.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
router.use(businessOnly);

router.get('/', handle(() => ({
  settings: commentSettings(),
  comments: listComments(),
  connected: metaStatus().pages.length > 0,
  approvalMode: Boolean(getAllSettings().draftMode)
})));
router.put('/settings', handle((req) => ({ settings: saveCommentSettings(req.body) })));

export default router;
