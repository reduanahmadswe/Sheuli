// Try the assistant from the dashboard: the same instructions as a real reply,
// but nothing is sent to WhatsApp or saved as a chat. Each try is a paid AI call.
import { Router } from 'express';
import config from '../config.js';
import { voiceSettings } from '../account.js';
import { generateReply } from '../ai.js';
import { getAllSettings, getContact, getDb } from '../db.js';
import { hasCredit } from '../credits.js';
import { isCostLimitReached, recordApiCost } from '../costGuard.js';
import { getCurrentActivity, getActivitySystemInstruction } from '../modes.js';
import { calendarService } from '../services/calendar.js';
import { availabilityContext } from '../availability.js';
import { createThrottle } from '../conversation.js';
import { cleanMessage } from './messageText.js';

const router = Router();
const allow = createThrottle(1500);

router.post('/', async (req, res) => {
  const message = cleanMessage(req.body?.message);
  if (!message) return res.status(400).json({ error: 'Message must be 1 to 2000 characters' });

  const contactId = typeof req.body?.contactId === 'string' ? req.body.contactId : '';
  if (contactId && !getContact(contactId)) return res.status(404).json({ error: 'Contact not found' });

  if (!hasCredit()) return res.status(402).json({ error: 'Your credit is finished.' });
  if (isCostLimitReached()) return res.status(429).json({ error: 'Today’s spending limit has been reached.' });
  if (!allow('test')) return res.status(429).json({ error: 'Wait a moment before the next try.' });

  const history = (Array.isArray(req.body?.history) ? req.body.history : [])
    .slice(-config.defaults.memoryLength)
    .map((m) => ({ direction: m?.from === 'assistant' ? 'out' : 'in', body: cleanMessage(m?.text) }))
    .filter((m) => m.body);

  const settings = getAllSettings();
  const events = await calendarService().eventsForReply();
  const shown = voiceSettings(settings);
  const activity = getActivitySystemInstruction(getCurrentActivity(shown, getDb(), new Date(), events), shown);
  const result = await generateReply({
    contactId: contactId || 'test-chat',
    incomingBody: message,
    history,
    isFirstReply: history.length === 0,
    // Trying the assistant never places an order.
    allowOrders: false,
    canPhoto: true,
    activityContext: activity,
    scheduleContext: availabilityContext(shown, events)
  });
  if (result.fallback) return res.status(502).json({ error: 'The AI could not be reached. Try again.' });

  await recordApiCost(result.model, result.promptTokens, result.completionTokens, 'test', result.cachedTokens);
  return res.json({ reply: result.reply, photos: result.photos || [] });
});

export default router;
