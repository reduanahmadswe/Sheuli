// Connecting and running the user's Telegram bot from the dashboard. The token
// goes in and never comes back out.
import { Router } from 'express';
import logger from '../logger.js';
import { setSetting } from '../db.js';
import { createThrottle } from '../conversation.js';
import {
  telegramStatus,
  verifyTelegram,
  connectTelegram,
  startTelegramBot,
  stopTelegramBot,
  disconnectTelegram,
  createOwnerLink,
  unlinkOwner,
  TelegramServiceError
} from '../telegram/service.js';

const router = Router();
const allow = createThrottle(1500);
const MAX_WELCOME = 1000;

const handle = (task) => async (req, res) => {
  try {
    res.json(await task(req));
  } catch (err) {
    if (err instanceof TelegramServiceError) return res.status(err.status).json({ error: err.message });
    logger.error({ err: err?.message || String(err) }, 'Telegram request failed');
    return res.status(500).json({ error: 'Something went wrong with Telegram. Try again.' });
  }
};

// Calls that reach Telegram are slowed down.
const throttled = (task) =>
  handle(async (req) => {
    if (!allow(req.path)) throw new TelegramServiceError('Wait a moment before the next try.', 429);
    return task(req);
  });

router.get('/', handle(() => telegramStatus()));
router.post('/verify', throttled((req) => verifyTelegram(req.body?.token)));
router.post('/connect', throttled((req) => connectTelegram(req.body?.token)));
router.post('/start', throttled(() => startTelegramBot()));
router.post('/stop', handle(() => stopTelegramBot()));
router.delete('/', handle(() => disconnectTelegram()));
router.post('/owner-link', handle(() => createOwnerLink()));
router.delete('/owner', handle(() => unlinkOwner()));

router.put('/options', handle((req) => {
  const { welcome, welcomeEnabled, whitelistOnly } = req.body || {};
  if (welcome !== undefined && (typeof welcome !== 'string' || welcome.length > MAX_WELCOME)) {
    throw new TelegramServiceError('The welcome message can be at most 1000 characters.');
  }
  for (const value of [welcomeEnabled, whitelistOnly]) {
    if (value !== undefined && typeof value !== 'boolean') throw new TelegramServiceError('That setting must be on or off.');
  }
  if (welcome !== undefined) setSetting('telegramWelcome', welcome.trim());
  if (welcomeEnabled !== undefined) setSetting('telegramWelcomeEnabled', welcomeEnabled);
  if (whitelistOnly !== undefined) setSetting('telegramWhitelistOnly', whitelistOnly);
  return telegramStatus();
}));

export default router;
