// Day arithmetic for the calendar grid. A "day key" is YYYY-MM-DD in the
// owner's timezone, whatever the device is set to.
import { inputToIso } from './zoned.js';

const pad = (n) => String(n).padStart(2, '0');
const toKey = (utc) => `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
const fromKey = (key) => new Date(`${key}T00:00:00Z`);

export function dayKey(date, timezone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(key, n) {
  const d = fromKey(key);
  d.setUTCDate(d.getUTCDate() + n);
  return toKey(d);
}

export const weekdayOf = (key) => fromKey(key).getUTCDay();

export function startOfWeek(key) {
  return addDays(key, -weekdayOf(key));
}

export function addMonths(key, n) {
  const d = fromKey(`${key.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return toKey(d);
}

// The days a view shows: one, seven, or the six weeks around the month.
export function visibleDays(view, anchor) {
  if (view === 'day') return [anchor];
  const start = view === 'week' ? startOfWeek(anchor) : startOfWeek(`${anchor.slice(0, 7)}-01`);
  const length = view === 'week' ? 7 : 42;
  return Array.from({ length }, (_, i) => addDays(start, i));
}

export const dayStart = (key, timezone) => new Date(inputToIso(`${key}T00:00`, timezone));

// A day key is already a calendar date, so it is printed as UTC.
export function formatKey(key, locale, options) {
  return fromKey(key).toLocaleDateString(locale, { timeZone: 'UTC', ...options });
}

// The events touching one day, with their place in it in minutes from midnight.
export function eventsOfDay(events, key, timezone) {
  const from = dayStart(key, timezone).getTime();
  const to = dayStart(addDays(key, 1), timezone).getTime();
  return events
    .map((event) => ({ event, start: new Date(event.start).getTime(), end: new Date(event.end).getTime() }))
    .filter((x) => x.start < to && x.end > from)
    .map((x) => ({
      event: x.event,
      allDay: x.event.allDay || (x.start <= from && x.end >= to),
      top: Math.max(0, (x.start - from) / 60000),
      bottom: Math.min(1440, (x.end - from) / 60000)
    }))
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
}

// Side-by-side columns for events that overlap, as Google Calendar does.
export function placeInColumns(items) {
  const placed = [];
  let cluster = [];
  let clusterEnd = -1;
  let columns = [];
  const flush = () => {
    for (const item of cluster) placed.push({ ...item, columns: columns.length });
    cluster = [];
    columns = [];
  };
  for (const item of items) {
    // A very short event still takes half an hour of room on screen.
    const end = Math.max(item.bottom, item.top + 30);
    if (item.top >= clusterEnd) flush();
    let column = columns.findIndex((until) => until <= item.top);
    if (column < 0) column = columns.length;
    columns[column] = end;
    clusterEnd = Math.max(clusterEnd, end);
    cluster.push({ ...item, column });
  }
  flush();
  return placed;
}
