// Who is the owner right now: busy, free, or in a mode? Pure functions (only
// schedule.js) so they can be unit tested (tests/availability.test.mjs).
//
// Events are plain objects: { id, title, location, start: Date, end: Date,
// allDay, busy, private }. What a contact may learn about them depends on the
// owner's privacy setting; descriptions and attendees are never even kept.
import { getZonedDateKey, isWithinScheduleWindow } from './schedule.js';

export const PRIORITY_SOURCES = ['manual', 'calendar', 'schedule'];
export const DEFAULT_PRIORITY = [...PRIORITY_SOURCES];
export const PRIVACY_LEVELS = ['private', 'busy', 'public'];
export const UPCOMING_MINUTES = 60;

// A full, de-duplicated order of the three sources; "default" is always last.
export function cleanPriority(list) {
  if (!Array.isArray(list)) return null;
  const picked = [...new Set(list.filter((s) => PRIORITY_SOURCES.includes(s)))];
  if (!picked.length) return null;
  return [...picked, ...PRIORITY_SOURCES.filter((s) => !picked.includes(s))];
}

const word = (list) => new RegExp(`(?<![a-z\\u0980-\\u09FF])(?:${list})(?![a-z\\u0980-\\u09FF])`, 'i');

// Read on the server only, to pick a harmless word for the reply. Anything
// that could be sensitive (a doctor, an interview...) is just "busy".
const CATEGORIES = [
  ['sleep', word('sleep|sleeping|nap|rest|ghum|ঘুম|ঘুমাবো|বিশ্রাম')],
  ['exam', word('exam|exams|test|quiz|midterm|porikkha|পরীক্ষা')],
  ['class', word('class|lecture|lab|tutorial|ক্লাস')],
  ['meeting', word('meeting|meet|call|sync|standup|stand-up|discussion|মিটিং|মিটিঙ')],
  ['prayer', word('prayer|namaz|namaj|jummah|jumma|নামাজ|জুমা')],
  ['lunch', word('lunch|dinner|খাবার|দুপুরের খাবার')],
  ['travel', word('travel|flight|bus|train|trip|journey|ভ্রমণ|যাত্রা')]
];

export function categorize(title = '') {
  return CATEGORIES.find(([, re]) => re.test(title))?.[0] || 'busy';
}

const PHRASES = {
  sleep: 'resting',
  exam: 'in an exam',
  class: 'in class',
  meeting: 'in a meeting',
  prayer: 'at prayer',
  lunch: 'having a meal',
  travel: 'travelling',
  busy: 'busy'
};

export function normalizePrivacy(settings = {}) {
  const level = PRIVACY_LEVELS.includes(settings.calendarPrivacy) ? settings.calendarPrivacy : 'private';
  return {
    level,
    shareTitle: level === 'public' && settings.calendarShareTitle === true,
    shareLocation: level === 'public' && settings.calendarShareLocation === true
  };
}

// The only description of an event that may reach a contact (through the AI).
export function publicLabel(event, settings = {}) {
  const privacy = normalizePrivacy(settings);
  if (privacy.level === 'busy') return 'busy';
  const generic = PHRASES[categorize(event.title)];
  // An event marked private in Google stays private whatever the setting.
  if (event.private) return generic;
  let label = generic;
  if (privacy.shareTitle && event.title) label = `${generic} ("${String(event.title).slice(0, 80)}")`;
  if (privacy.shareLocation && event.location) label += ` at ${String(event.location).slice(0, 80)}`;
  return label;
}

const busyEvents = (events) => (events || []).filter((e) => e.busy !== false && e.end > e.start);

// The event happening now (a timed one wins over an all-day one; of several,
// the most recently started), when the owner is next free (overlapping and
// back-to-back events are joined), and what is coming.
export function analyzeEvents(events, now = new Date()) {
  const list = busyEvents(events).sort((a, b) => a.start - b.start);
  const running = list.filter((e) => e.start <= now && e.end > now);
  const current = running.sort((a, b) => Number(a.allDay) - Number(b.allDay) || b.start - a.start)[0] || null;

  let freeAt = null;
  if (current) {
    freeAt = current.end;
    // The all-day event would hide when the timed one ends.
    for (const e of list) {
      if (Boolean(e.allDay) !== Boolean(current.allDay)) continue;
      if (e.start <= freeAt && e.end > freeAt) freeAt = e.end;
    }
  }
  const upcoming = list.filter((e) => e.start > now);
  const next = upcoming.find((e) => !e.allDay) || null;
  return { current, freeAt, next, upcoming };
}

export function formatTime(date, timezone, now = new Date()) {
  const time = date.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' });
  if (getZonedDateKey(date, timezone) === getZonedDateKey(now, timezone)) return time;
  const day = date.toLocaleDateString('en-US', { timeZone: timezone, weekday: 'short', month: 'short', day: 'numeric' });
  return `${time} on ${day}`;
}

// Applies the owner's priority order. Returns
// { source: 'manual'|'calendar'|'schedule'|'default', mode, event?, freeAt? }.
export function resolveAvailability(settings = {}, events = [], now = new Date()) {
  const order = cleanPriority(settings.modePriority) || DEFAULT_PRIORITY;
  const timezone = settings.timezone || 'Asia/Dhaka';
  const analysis = analyzeEvents(events, now);

  for (const source of order) {
    if (source === 'manual' && settings.activeMode && settings.activeMode !== 'normal') {
      return { source, mode: settings.activeMode, analysis };
    }
    if (source === 'calendar' && analysis.current) {
      return { source, mode: 'calendar', category: categorize(analysis.current.title), event: analysis.current, freeAt: analysis.freeAt, analysis };
    }
    if (
      source === 'schedule' &&
      settings.mode === 'schedule' &&
      settings.scheduleModeId &&
      settings.scheduleModeId !== 'normal' &&
      isWithinScheduleWindow({ ...settings, timezone }, now)
    ) {
      return { source, mode: settings.scheduleModeId, analysis };
    }
  }
  return { source: 'default', mode: 'normal', analysis };
}

// Short lines for the AI about commitments, already filtered for privacy.
export function availabilityContext(settings = {}, events = [], now = new Date()) {
  const timezone = settings.timezone || 'Asia/Dhaka';
  const { current, freeAt, upcoming } = analyzeEvents(events, now);
  const horizon = now.getTime() + 24 * 3600 * 1000;
  const lines = [];
  if (current) lines.push(`Now: ${publicLabel(current, settings)} until ${formatTime(freeAt, timezone, now)}.`);
  for (const e of upcoming.filter((x) => !x.allDay && x.start.getTime() <= horizon).slice(0, 3)) {
    const minutes = Math.round((e.start - now) / 60000);
    const soon = minutes <= UPCOMING_MINUTES ? ` (starts in ${minutes} min: suggest talking after it ends)` : '';
    lines.push(`Later: ${publicLabel(e, settings)} ${formatTime(e.start, timezone, now)} – ${formatTime(e.end, timezone, now)}${soon}.`);
  }
  if (!lines.length) return '';
  lines.push('Use these only when availability or timing matters. Never reveal anything about the calendar beyond what is written here.');
  return lines.join('\n');
}
