// The Calendar and Availability pages. Event details go only to the owner's
// own dashboard. Connecting and disconnecting Google happens in the gateway.
import { Router } from 'express';
import { getAllSettings, getDb } from '../db.js';
import { calendarService, CalendarError } from '../services/calendar.js';
import { saveCalendarEvent, deleteLocalEvent } from '../services/googleCalendar.js';
import { resolveAvailability, publicLabel, formatTime } from '../availability.js';
import { cleanEventInput } from '../eventInput.js';
import { MODES } from '../modes.js';

const router = Router();
const DAY_MS = 24 * 3600 * 1000;

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    const status = err instanceof CalendarError ? err.status : 500;
    res.status(status).json({ error: status === 500 ? 'Calendar request failed' : err.message });
  }
};

const view = (e) => ({ ...e, start: e.start.toISOString(), end: e.end.toISOString() });

router.get('/status', (req, res) => {
  const calendar = calendarService();
  const c = calendar.connection();
  res.json({
    connected: calendar.connected(),
    email: c?.google_email || null,
    lastSyncAt: c?.last_sync_at || null,
    error: c?.last_error || null
  });
});

router.get('/events', handle(async (req, res) => {
  const now = new Date();
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(now.getTime() - DAY_MS);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date(now.getTime() + 30 * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to - from > 62 * DAY_MS) {
    return res.status(400).json({ error: 'Choose a range of up to 62 days.' });
  }
  const query = String(req.query.q || '').trim().slice(0, 100);
  const events = await calendarService().list({ from, to, query });
  return res.json({ events: events.map(view), timezone: getAllSettings().timezone });
}));

router.post('/events', handle(async (req, res) => {
  const { value, error } = cleanEventInput(req.body, { partial: false });
  if (error) return res.status(400).json({ error });
  const calendar = calendarService();
  if (calendar.connected()) return res.status(201).json({ event: view(await calendar.create(value)) });
  saveCalendarEvent(getDb(), { summary: value.title, startTime: value.start.toISOString(), endTime: value.end.toISOString() });
  return res.status(201).json({ ok: true });
}));

router.patch('/events/:id', handle(async (req, res) => {
  if (req.params.id.startsWith('local:')) return res.status(400).json({ error: 'Events saved only in Sheuli cannot be edited.' });
  const { value, error } = cleanEventInput(req.body, { partial: true });
  if (error) return res.status(400).json({ error });
  return res.json({ event: view(await calendarService().update(req.params.id, value)) });
}));

router.delete('/events/:id', handle(async (req, res) => {
  const { id } = req.params;
  if (id.startsWith('local:')) {
    if (!deleteLocalEvent(getDb(), Number(id.slice('local:'.length)))) return res.status(404).json({ error: 'Event not found' });
  } else {
    await calendarService().remove(id, String(req.query.calendarId || ''));
  }
  return res.json({ ok: true });
}));

router.get('/calendars', handle(async (req, res) => {
  const calendar = calendarService();
  if (!calendar.connected()) return res.json({ calendars: [] });
  return res.json({ calendars: await calendar.calendars() });
}));

router.put('/calendars', handle(async (req, res) => {
  const calendar = calendarService();
  if (!calendar.connected()) return res.status(409).json({ error: 'Google Calendar is not connected.' });
  return res.json({ selected: calendar.selectCalendars(req.body?.ids) });
}));

router.post('/sync', handle(async (req, res) => {
  const calendar = calendarService();
  calendar.invalidate();
  await calendar.eventsForReply();
  return res.json({ ok: true });
}));

router.get('/availability', handle(async (req, res) => {
  const settings = getAllSettings();
  const now = new Date();
  const events = await calendarService().eventsForReply();
  const state = resolveAvailability(settings, events, now);
  const { next, upcoming, freeAt } = state.analysis;
  return res.json({
    available: state.source === 'default',
    source: state.source,
    mode: state.mode,
    modeName: state.mode === 'calendar' ? null : MODES[state.mode]?.name || state.mode,
    currentEvent: state.analysis.current ? view(state.analysis.current) : null,
    // What a contact would be told about the current event.
    sharedAs: state.analysis.current ? publicLabel(state.analysis.current, settings) : null,
    nextAvailableAt: freeAt ? freeAt.toISOString() : null,
    nextAvailableText: freeAt ? formatTime(freeAt, settings.timezone, now) : null,
    next: next ? view(next) : null,
    upcoming: upcoming.slice(0, 5).map(view),
    priority: settings.modePriority
  });
}));

export default router;
