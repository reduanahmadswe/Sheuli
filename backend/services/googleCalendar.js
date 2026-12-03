import config from '../config.js';
import logger from '../logger.js';
import { parseWhen } from '../reminders.js';
import { getSetting, setSetting, getAllSettings } from '../db.js';

// "/schedule dentist tomorrow 5pm", read in the owner's timezone.
export function parseNaturalLanguageEvent(text, now = new Date(), timezone = config.timezone) {
  const when = parseWhen(text, now, timezone);
  // Without a time it goes one hour ahead, on the hour.
  const startAt = when?.at || new Date(Math.floor(now.getTime() / 3600000) * 3600000 + 3600000);

  // Everything up to the word "schedule" is the command (or the assistant's name).
  let summary = text.trim().replace(/^.*?\bschedule\b[\s:]*/i, '');
  for (const part of when?.matched || []) summary = summary.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '');
  summary = summary.replace(/\b(at|on)\b\s*$/i, '').replace(/\s+/g, ' ').replace(/^(a|an|the)\s+/i, '').trim() || 'Meeting / Event';

  const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
  const show = (options) => startAt.toLocaleString('en-US', { timeZone: timezone, ...options });

  return {
    summary: summary.charAt(0).toUpperCase() + summary.slice(1),
    startTime: startAt.toISOString(),
    endTime: endAt.toISOString(),
    displayTime: show({ hour: 'numeric', minute: '2-digit' }),
    displayDate: show({ weekday: 'short', month: 'short', day: 'numeric' })
  };
}

export function saveCalendarEvent(db, event) {
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        summary TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const stmt = db.prepare('INSERT INTO calendar_events (summary, start_time, end_time, description) VALUES (?, ?, ?, ?)');
    const result = stmt.run(event.summary, event.startTime, event.endTime, event.description || '');

    logger.info({ eventId: result.lastInsertRowid, summary: event.summary }, 'Calendar event saved successfully');

    // Also update in JSON setting store for easy external backup/API sync
    const stored = getSetting('calendarEvents', '[]');
    let eventsList = [];
    try { eventsList = JSON.parse(stored); } catch {}
    eventsList.push({ ...event, id: result.lastInsertRowid });
    setSetting('calendarEvents', JSON.stringify(eventsList));

    return { ...event, id: result.lastInsertRowid };
  } catch (err) {
    logger.error({ err: err?.message || err }, 'Failed to save calendar event');
    throw err;
  }
}

export function deleteLocalEvent(db, id) {
  try {
    return db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id).changes > 0;
  } catch {
    return false;
  }
}

export function getUpcomingEvents(db, daysAhead = 7) {
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        summary TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const nowIso = new Date().toISOString();
    const futureDate = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();

    const stmt = db.prepare('SELECT * FROM calendar_events WHERE end_time >= ? AND start_time <= ? ORDER BY start_time ASC');
    return stmt.all(nowIso, futureDate);
  } catch {
    return [];
  }
}

export function getCurrentRunningCalendarEvent(db, now = new Date()) {
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        summary TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const nowIso = now.toISOString();
    const stmt = db.prepare(
      'SELECT * FROM calendar_events WHERE start_time <= ? AND end_time >= ? ORDER BY start_time DESC LIMIT 1'
    );
    return stmt.get(nowIso, nowIso) || null;
  } catch (err) {
    logger.warn({ err: err?.message || err }, 'Failed to check current running calendar event');
    return null;
  }
}

export function getScheduleSummaryForDate(db, targetDateStr = 'today') {
  const events = getUpcomingEvents(db, 7);
  const owner = getAllSettings().effectiveOwnerName;
  if (!events || events.length === 0) {
    return `${owner} has no scheduled calendar events for today and is free.`;
  }

  const list = events.map((e) => {
    const format = { timeZone: config.timezone, weekday: 'short', hour: 'numeric', minute: '2-digit' };
    const sDate = new Date(e.start_time).toLocaleString('en-US', format);
    const eDate = new Date(e.end_time).toLocaleString('en-US', format);
    return `• ${e.summary} (${sDate} - ${eDate})`;
  }).join('\n');

  return `${owner}'s schedule:\n${list}`;
}

export default {
  parseNaturalLanguageEvent,
  saveCalendarEvent,
  getUpcomingEvents,
  getCurrentRunningCalendarEvent,
  getScheduleSummaryForDate
};

