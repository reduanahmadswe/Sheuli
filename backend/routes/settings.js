import express, { Router } from 'express';
import config from '../config.js';
import { isAllowedModel, MODEL_PRICES } from '../models.js';
import { getAllSettings, setSetting, cleanName, setModeTimer, copyPersonalProfile, mediaInUse } from '../db.js';
import { MAX_MEDIA_BYTES, saveMedia, mediaPath, mediaKind, removeMedia } from '../media.js';
import { cleanStyleSamples } from '../personal.js';
import { cleanPriority, PRIVACY_LEVELS } from '../availability.js';
import { MODES } from '../modes.js';

const router = Router();

// Schedule fields (mode, scheduleStart/End, scheduleDays) are managed exclusively
// through GET/PUT /api/settings/schedule — timezone is never user-editable, it
// always comes from the server's TIMEZONE env var.
const EDITABLE_KEYS = [
  'autoReplyEnabled',
  'assistantName',
  'ownerName',
  'model',
  'rateLimitPerHour',
  'ownerPauseMinutes',
  'costLimitDaily',
  'dailySummaryEnabled',
  'dailySummaryTime',
  'dailySummarySkipIfEmpty',
  'activeMode',
  'voiceReplyMode',
  'ttsVoice',
  'religion',
  'customRules',
  'customInstructions',
  'emojiEnabled',
  'styleSamples',
  'quietEndings',
  'memoryEnabled',
  'draftMode',
  'whatsappGroupsEnabled',
  'remindersEnabled',
  'knowledge',
  'uiLanguage',
  'onboardingDone',
  'modePriority',
  'scheduleModeId',
  'calendarPrivacy',
  'calendarShareTitle',
  'calendarShareLocation',
  'askOwnerEnabled',
  'ownerChatEnabled',
  'welcomeMessage',
  'imageMatching',
  'holdingMessage',
  'mergeWindowSeconds'
];
const BOOLEAN_KEYS = ['quietEndings', 'memoryEnabled', 'draftMode', 'whatsappGroupsEnabled', 'remindersEnabled', 'onboardingDone', 'calendarShareTitle', 'calendarShareLocation', 'askOwnerEnabled', 'ownerChatEnabled'];
const MAX_KNOWLEDGE = 3000;

const RELIGIONS = new Set(['islam', 'hindu', 'christian', 'buddhist', 'other']);
const MAX_RULES = 30;

// Profile rules end up in the AI prompt: keep them short and plain text.
function cleanRules(rules) {
  if (!Array.isArray(rules)) return null;
  return rules
    .map((r) => ({
      trigger: String(r?.trigger ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
      reply: String(r?.reply ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
    }))
    .filter((r) => r.trigger && r.reply)
    .slice(0, MAX_RULES);
}

const NUMERIC_KEYS = new Set(['costLimitDaily', 'rateLimitPerHour', 'ownerPauseMinutes']);
const NAME_KEYS = new Set(['assistantName', 'ownerName']);

router.get('/modes', (req, res) => {
  res.json({ modes: Object.values(MODES).map(({ id, name }) => ({ id, name })) });
});

router.get('/', (req, res) => {
  res.json(getAllSettings());
});

// A business starts with nothing from the personal account; this brings it over.
router.post('/copy-personal', (req, res) => {
  const copied = copyPersonalProfile();
  const settings = getAllSettings();
  req.app.get('io')?.emit('settings:updated', settings);
  res.json({ copied, settings });
});

// The photo or voice clip sent with the welcome message.
const rawMedia = express.raw({ type: 'application/octet-stream', limit: MAX_MEDIA_BYTES });
const readMedia = (req, res, next) =>
  rawMedia(req, res, (err) => (err ? res.status(err.status || 400).json({ error: err.status === 413 ? 'The file must be 4 MB or smaller.' : 'Could not read the upload.' }) : next()));

function setWelcomeMedia(req, res, name) {
  const before = getAllSettings().welcomeMedia;
  setSetting('welcomeMedia', name);
  if (before && !mediaInUse(before)) removeMedia(before);
  const settings = getAllSettings();
  req.app.get('io')?.emit('settings:updated', settings);
  res.json(settings);
}

router.post('/welcome-media', readMedia, (req, res) => {
  let saved;
  try {
    saved = saveMedia(req.body);
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }
  if (saved.kind === 'document') {
    removeMedia(saved.file);
    return res.status(400).json({ error: 'Use a JPG, PNG or WebP photo, or an MP3, M4A or OGG voice file.' });
  }
  return setWelcomeMedia(req, res, saved.file);
});

router.delete('/welcome-media', (req, res) => setWelcomeMedia(req, res, ''));

router.get('/welcome-media', (req, res) => {
  const name = getAllSettings().welcomeMedia;
  const file = name && mediaPath(name);
  if (!file) return res.status(404).json({ error: 'No file.' });
  res.set('Cache-Control', 'no-store');
  res.type(mediaKind(name) === 'audio' && name.endsWith('.m4a') ? 'audio/mp4' : name.split('.').pop());
  return res.sendFile(file, { dotfiles: 'allow' });
});

router.put('/', (req, res) => {
  const updates = req.body || {};

  for (const [key, max] of [['welcomeMessage', 1000], ['holdingMessage', 280]]) {
    if (updates[key] !== undefined) updates[key] = String(updates[key] ?? '').trim().slice(0, max);
  }
  if (updates.mergeWindowSeconds !== undefined) {
    const seconds = Number(updates.mergeWindowSeconds);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 15) return res.status(400).json({ error: 'Wait time must be 0 to 15 seconds.' });
    updates.mergeWindowSeconds = seconds;
  }

  if (updates.imageMatching !== undefined && !['strict', 'balanced', 'off'].includes(updates.imageMatching)) {
    return res.status(400).json({ error: 'Choose how strict photo matching should be.' });
  }

  if (updates.costLimitDaily !== undefined) {
    const value = Number(updates.costLimitDaily);
    if (!Number.isFinite(value) || value <= 0) {
      return res.status(400).json({ error: 'costLimitDaily must be a positive number' });
    }
  }
  if (updates.rateLimitPerHour !== undefined) {
    const value = Number(updates.rateLimitPerHour);
    // 0 is a deliberate special case: rate limiting completely off (unlimited).
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      return res.status(400).json({ error: 'rateLimitPerHour must be a whole number between 0 (unlimited) and 100' });
    }
  }
  if (updates.ownerPauseMinutes !== undefined) {
    const value = Number(updates.ownerPauseMinutes);
    if (!Number.isInteger(value) || value < 0 || value > 1440) {
      return res.status(400).json({ error: 'ownerPauseMinutes must be between 0 (never pause) and 1440' });
    }
  }
  if (updates.dailySummaryTime !== undefined && !/^\d{2}:\d{2}$/.test(updates.dailySummaryTime)) {
    return res.status(400).json({ error: 'dailySummaryTime must be in HH:MM format' });
  }

  if (updates.model !== undefined && !isAllowedModel(updates.model)) {
    return res.status(400).json({ error: `model must be one of: ${Object.keys(MODEL_PRICES).join(', ')}` });
  }

  if (updates.religion !== undefined && !RELIGIONS.has(updates.religion)) {
    return res.status(400).json({ error: 'religion must be one of: islam, hindu, christian, buddhist, other' });
  }
  if (updates.customRules !== undefined) {
    const rules = cleanRules(updates.customRules);
    if (!rules) return res.status(400).json({ error: 'customRules must be a list of { trigger, reply }' });
    updates.customRules = rules;
  }
  if (updates.customInstructions !== undefined) {
    updates.customInstructions = String(updates.customInstructions ?? '').trim().slice(0, 1500);
  }

  if (updates.styleSamples !== undefined) {
    const samples = cleanStyleSamples(updates.styleSamples);
    if (!samples) return res.status(400).json({ error: 'styleSamples must be a list of messages' });
    updates.styleSamples = samples;
  }
  const notBoolean = BOOLEAN_KEYS.find((key) => updates[key] !== undefined && typeof updates[key] !== 'boolean');
  if (notBoolean) return res.status(400).json({ error: `${notBoolean} must be true or false` });

  if (updates.uiLanguage !== undefined && !['en', 'bn'].includes(updates.uiLanguage)) {
    return res.status(400).json({ error: 'uiLanguage must be en or bn' });
  }
  if (updates.knowledge !== undefined) {
    if (typeof updates.knowledge !== 'string') return res.status(400).json({ error: 'knowledge must be text' });
    updates.knowledge = updates.knowledge.trim().slice(0, MAX_KNOWLEDGE);
  }

  if (updates.modePriority !== undefined) {
    const order = cleanPriority(updates.modePriority);
    if (!order) return res.status(400).json({ error: 'modePriority must list manual, calendar or schedule' });
    updates.modePriority = order;
  }
  if (updates.scheduleModeId !== undefined && updates.scheduleModeId !== '' && !Object.hasOwn(MODES, updates.scheduleModeId)) {
    return res.status(400).json({ error: 'Unknown mode' });
  }
  if (updates.calendarPrivacy !== undefined && !PRIVACY_LEVELS.includes(updates.calendarPrivacy)) {
    return res.status(400).json({ error: 'calendarPrivacy must be private, busy or public' });
  }

  const minutes = Number(updates.modeMinutes ?? 0);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    return res.status(400).json({ error: 'modeMinutes must be between 0 and 1440' });
  }
  if (updates.activeMode !== undefined) setModeTimer(updates.activeMode, minutes);

  for (const key of EDITABLE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      let value = updates[key];
      if (NUMERIC_KEYS.has(key)) value = Number(value);
      if (NAME_KEYS.has(key)) value = cleanName(value);
      setSetting(key, value);
    }
  }

  const settings = getAllSettings();
  req.app.get('io')?.emit('settings:updated', settings);
  res.json(settings);
});


export default router;
