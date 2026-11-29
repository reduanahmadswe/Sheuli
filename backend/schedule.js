// Pure schedule-evaluation logic, kept dependency-free (no db.js / whatsapp.js
// imports) so it can be unit tested directly (see backend/tests/schedule.test.mjs).
//
// The core rule: isAssistantActive(settings, now) is a pure function re-evaluated
// on every incoming message — there is no timer that "flips a flag" and could
// drift or be missed across a restart. A timer may exist elsewhere purely to
// push a fresh status to the dashboard; it must never be the source of truth.

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DEFAULT_DAYS = [...WEEKDAYS];

function previousWeekday(weekday) {
  const i = WEEKDAYS.indexOf(weekday);
  if (i === -1) return weekday;
  return WEEKDAYS[(i + 6) % 7];
}

export function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

export function getZonedParts(date, timezone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = fmt.formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return { weekday: map.weekday, time: `${map.hour}:${map.minute}` };
}

// Returns the calendar date (YYYY-MM-DD) that `date` falls on inside `timezone`.
// Used to key daily cost totals / backup runs / summary "already sent today"
// checks — everything that must reset at LOCAL midnight, not UTC midnight.
export function getZonedDateKey(date, timezone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function getTimezoneOffsetMinutes(date, timezone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return (asUtc - date.getTime()) / 60000;
}

// The UTC instant range [start, end) that corresponds to one full local calendar
// day in `timezone` containing `date` — i.e. local midnight to local midnight.
export function getZonedDayBoundsUtc(date, timezone) {
  const offsetMin = getTimezoneOffsetMinutes(date, timezone);
  const [y, m, d] = getZonedDateKey(date, timezone).split('-').map(Number);
  const startUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMin * 60000;
  return { startUtc: new Date(startUtcMs), endUtc: new Date(startUtcMs + 24 * 60 * 60 * 1000) };
}

// Formats a JS Date as the 'YYYY-MM-DD HH:MM:SS' UTC string SQLite's
// datetime('now') produces, so it can be compared lexicographically against
// stored created_at columns.
export function toSqliteUtc(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Is `now` inside the configured schedule window, honoring day-of-week and
 * overnight (start > end) windows correctly? An overnight window like
 * 23:00-07:30 on "Mon" is still considered Monday's window during the
 * post-midnight portion (e.g. Tue 03:00) — the day check for that portion
 * looks at *yesterday's* weekday, not today's.
 */
export function isWithinScheduleWindow({ scheduleStart, scheduleEnd, scheduleDays, timezone }, now = new Date()) {
  const days = Array.isArray(scheduleDays) && scheduleDays.length ? scheduleDays : DEFAULT_DAYS;
  const { weekday, time } = getZonedParts(now, timezone);
  const startMin = toMinutes(scheduleStart);
  const endMin = toMinutes(scheduleEnd);
  const curMin = toMinutes(time);

  if (startMin === endMin) {
    // Degenerate window (start === end): treat as "always on" for the configured days only.
    return days.includes(weekday);
  }

  if (startMin < endMin) {
    // Same-day window, e.g. 09:00-17:00
    return days.includes(weekday) && curMin >= startMin && curMin < endMin;
  }

  // Overnight window, e.g. 23:00-07:30
  if (curMin >= startMin) {
    // Evening portion belongs to TODAY's scheduled day
    return days.includes(weekday);
  }
  if (curMin < endMin) {
    // Early-morning portion belongs to YESTERDAY's scheduled day
    return days.includes(previousWeekday(weekday));
  }
  return false;
}

export function isAssistantActive(settings, now = new Date()) {
  if (settings.mode === 'schedule') {
    return isWithinScheduleWindow(settings, now);
  }
  return Boolean(settings.autoReplyEnabled);
}

/**
 * Bounded simulation (minute resolution, up to 7 days ahead) to find when the
 * active/inactive state will next flip. Only used for dashboard display, never
 * for enforcement — enforcement always re-evaluates isAssistantActive() live.
 */
export function computeNextChange(settings, now = new Date()) {
  const currentActive = isAssistantActive(settings, now);
  const MAX_MINUTES = 7 * 24 * 60;
  for (let i = 1; i <= MAX_MINUTES; i += 1) {
    const check = new Date(now.getTime() + i * 60000);
    if (isAssistantActive(settings, check) !== currentActive) {
      return check;
    }
  }
  return null;
}

export function getScheduleStatus(settings, now = new Date()) {
  const active = isAssistantActive(settings, now);
  const status = { mode: settings.mode, active };

  if (settings.mode === 'schedule') {
    const nextChange = computeNextChange(settings, now);
    status.nextChangeAt = nextChange ? nextChange.toISOString() : null;
    status.scheduleStart = settings.scheduleStart;
    status.scheduleEnd = settings.scheduleEnd;
    status.scheduleDays = Array.isArray(settings.scheduleDays) && settings.scheduleDays.length
      ? settings.scheduleDays
      : DEFAULT_DAYS;
    status.timezone = settings.timezone;
  }

  return status;
}

export default {
  WEEKDAYS,
  DEFAULT_DAYS,
  toMinutes,
  getZonedParts,
  getZonedDateKey,
  getZonedDayBoundsUtc,
  toSqliteUtc,
  isWithinScheduleWindow,
  isAssistantActive,
  computeNextChange,
  getScheduleStatus
};
