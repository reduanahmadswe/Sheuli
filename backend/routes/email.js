// The Email page (business accounts). Connecting and disconnecting Gmail
// happens in the gateway.
import { Router } from 'express';
import { createThrottle } from '../conversation.js';
import { getSetting } from '../db.js';
import { accountProfile } from '../account.js';
import { googleConfig } from '../google.js';
import { emailChannel, gmailService, getEmailSettings, saveEmailSettings, listRules, saveRule, removeRule, listMessages, CHECK_EVERY_MS } from '../email.js';
import { validateDesign, renderEmail } from '../emailTemplate.js';
import { CatalogError } from '../sheetParse.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
const allow = createThrottle(5000);
router.use(businessOnly);

function view() {
  const gmail = gmailService();
  const connected = gmail.connected();
  return {
    google: { available: googleConfig().enabled, connected, email: connected ? gmail.connection().google_email : null },
    settings: getEmailSettings(),
    rules: listRules(),
    messages: listMessages(),
    status: getSetting('emailStatus', null),
    checkMinutes: CHECK_EVERY_MS / 60000
  };
}

router.get('/', handle(() => view()));
router.put('/settings', handle((req) => {
  saveEmailSettings(req.body || {});
  return view();
}));
router.put('/rules', handle((req) => {
  saveRule(req.body || {});
  return view();
}));
router.delete('/rules', handle((req) => {
  removeRule(req.query.pattern);
  return view();
}));
router.post('/check', handle(async () => {
  if (!allow('check')) throw new CatalogError('Wait a moment before the next try.', 429);
  await emailChannel.check();
  return view();
}));
router.post('/preview', handle((req) => {
  const design = validateDesign(req.body?.design, getEmailSettings().design);
  return renderEmail({ design, business: accountProfile().business, body: String(req.body?.body || '').slice(0, 2000) });
}));
router.post('/messages/:id/send', handle(async (req) => {
  await emailChannel.send(req.params.id, req.body?.text);
  return view();
}));
router.post('/messages/:id/discard', handle((req) => {
  emailChannel.discard(req.params.id);
  return view();
}));

export default router;
