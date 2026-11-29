import { Router } from 'express';
import config from '../config.js';
import { getConnectionStatus, getSelfChatId, getClientInfo, isSwitchingAccount, getConnectionDetails } from '../whatsapp.js';
import { getAllSettings, getMessageCount, getLastMessageTimestamps, getDailyCost } from '../db.js';
import { isAssistantActive, getZonedDateKey } from '../schedule.js';

const router = Router();

function autoReplyReason(settings) {
  const active = isAssistantActive(settings);
  if (settings.mode === 'schedule') {
    return active
      ? `on — within the scheduled window (${settings.scheduleStart}–${settings.scheduleEnd} ${config.timezone})`
      : `off — outside the scheduled window (${settings.scheduleStart}–${settings.scheduleEnd} ${config.timezone})`;
  }
  return active ? 'on — manually turned on' : 'off — manually turned off';
}

router.get('/', (req, res) => {
  const settings = getAllSettings();
  const selfId = getSelfChatId();
  const dateKey = getZonedDateKey(new Date(), config.timezone);
  const todayCost = getDailyCost(dateKey);
  const { lastIncomingAt, lastReplyAt } = getLastMessageTimestamps();
  const details = getConnectionDetails();

  res.json({
    whatsapp: {
      state: details.status,
      number: selfId ? selfId.replace('@c.us', '').replace('@lid', '') : (details.info?.number || null),
      name: details.info?.name || null,
      loadingPercent: details.loadingPercent,
      loadingMessage: details.loadingMessage,
      switchingAccount: details.switchingAccount,
      sessionRecoveryFailed: details.sessionRecoveryFailed,
      pairingRejectedHint: details.pairingRejectedHint
    },
    autoReply: {
      active: isAssistantActive(settings),
      reason: autoReplyReason(settings)
    },
    database: {
      path: config.dbPath,
      messageCount: getMessageCount()
    },
    cost: {
      todayEstimated: Number(todayCost.estimatedCost.toFixed(4)),
      dailyLimit: settings.costLimitDaily
    },
    env: {
      openaiApiKeyPresent: Boolean(config.openaiApiKey)
    },
    lastIncomingAt,
    lastReplyAt,
    serverTime: new Date().toISOString(),
    uptimeSeconds: process.uptime()
  });
});

export default router;
