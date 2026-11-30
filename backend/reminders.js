// Reading a time out of an ordinary message ("kal 5 tay call dio", "কাল ৫টায়
// ফোন দিও", "tomorrow at 5pm") in the owner's timezone. Depends only on
// schedule.js so it can be unit tested (see tests/features.test.mjs).
import { getZonedDayBoundsUtc, getZonedParts, toMinutes } from './schedule.js';

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// Not followed by another letter, so "5 ta" does not match "5 taka".
const END = '(?![a-z\\u0980-\\u09FF])';
const START = '(?<![a-z\\u0980-\\u09FF])';

const word = (list) => new RegExp(`${START}(?:${list})${END}`);

const DAYS = [
  { offset: 2, re: word('porshu|day after tomorrow|পরশু') },
  { offset: 1, re: word('tomorrow|tmrw|kalke|kal|agamikal|আগামীকাল|কালকে|কাল') },
  { offset: 0, re: word('today|tonight|ajke|ajk|aj|আজকে|আজ') }
];

// `pm` decides which half of the day a bare hour belongs to.
const PERIODS = [
  { re: word('sokal|shokal|morning|সকালে|সকাল|ভোরে|ভোর'), pm: () => false },
  { re: word('dupur|dupure|noon|দুপুরে|দুপুর'), pm: (h) => h < 6 || h === 12 },
  { re: word('bikal|bikale|bikel|afternoon|বিকালে|বিকেলে|বিকাল|বিকেল'), pm: () => true },
  { re: word('shondha|sondha|sondhay|shondhay|evening|সন্ধ্যায়|সন্ধ্যা'), pm: () => true },
  { re: word('rat|rate|raat|night|tonight|রাতে|রাত'), pm: (h) => h >= 5 && h !== 12 }
];

const RELATIVE = new RegExp(
  `(?:${START}in\\s+)?(\\d{1,3})\\s*(minutes?|mins?|min|মিনিট|ghonta|ghontar|hours?|hrs?|hr|ঘণ্টা|ঘন্টা)\\s*(?:por|pore|later|পর|পরে)?${END}`
);
const CLOCK = [
  { re: new RegExp(`${START}(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)${END}`), strong: true },
  { re: new RegExp(`${START}(\\d{1,2})(?::(\\d{2}))?\\s*(?:tay|টায়|টার দিকে|tar dike|tar)${END}`), strong: true },
  { re: new RegExp(`${START}at\\s+(\\d{1,2})(?::(\\d{2}))?${END}`), strong: true },
  { re: new RegExp(`${START}(\\d{1,2}):(\\d{2})${END}`), strong: true },
  // "5 ta" alone also counts things, so it needs a day or part of day.
  { re: new RegExp(`${START}(\\d{1,2})(?::(\\d{2}))?\\s*(?:ta|টা|টার)${END}`), strong: false }
];

const normalize = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)));

// Returns { at: Date, matched: string[] } for a time in the future, or null.
export function parseWhen(text, now = new Date(), timezone = 'Asia/Dhaka') {
  const input = normalize(text);

  const day = DAYS.find((d) => d.re.test(input));
  const period = PERIODS.find((p) => p.re.test(input));
  const clock = CLOCK.map((c) => ({ ...c, match: input.match(c.re) })).find(
    (c) => c.match && (c.strong || day || period)
  );

  if (!clock) {
    const relative = input.match(RELATIVE);
    if (!relative) return null;
    const hours = /gh|hour|hr|ঘ/.test(relative[2]);
    const ms = Number(relative[1]) * (hours ? HOUR_MS : 60000);
    if (!(ms > 0) || ms > 7 * DAY_MS) return null;
    return { at: new Date(now.getTime() + ms), matched: [relative[0]] };
  }

  let hour = Number(clock.match[1]);
  const minute = Number(clock.match[2] || 0);
  const suffix = clock.match[3]?.replace(/\./g, '');
  if (hour > 23 || minute > 59) return null;

  if (hour <= 12) {
    if (suffix) hour = (hour % 12) + (suffix === 'pm' ? 12 : 0);
    else if (period) hour = (hour % 12) + (period.pm(hour) ? 12 : 0);
    // Without any hint, 1–6 means the afternoon and 7–11 the morning.
    else if (hour >= 1 && hour <= 6) hour += 12;
  }

  // The bounds carry `now`'s milliseconds; without rounding, the same message
  // twice would give two slightly different times.
  const dayStart = Math.round(getZonedDayBoundsUtc(now, timezone).startUtc.getTime() / 60000) * 60000;
  let at = dayStart + (day?.offset || 0) * DAY_MS + (hour * 60 + minute) * 60000;

  if (at <= now.getTime()) {
    const nowMinutes = toMinutes(getZonedParts(now, timezone).time);
    // "8 tay" said in the afternoon means this evening.
    const laterToday = !suffix && !period && hour < 12 && (hour + 12) * 60 + minute > nowMinutes;
    if (laterToday) at += 12 * HOUR_MS;
    else if (!day) at += DAY_MS;
    else return null;
  }

  const matched = [clock.match[0]];
  for (const found of [day && input.match(day.re), period && input.match(period.re)]) {
    if (found) matched.push(found[0]);
  }
  return { at: new Date(at), matched };
}

// Words that turn "a time was mentioned" into "something to remember".
const ACTION = /call|phone|fon\b|ফোন|কল|meet|meeting|dekha|দেখা|pathao|pathiye|pathas|পাঠা|send|remind|mone|মনে|ashbo|asbo|ashbe|আসব|আসবে|aschi/;

export function detectReminder(text, now = new Date(), timezone = 'Asia/Dhaka') {
  if (!ACTION.test(normalize(text))) return null;
  return parseWhen(text, now, timezone);
}

export function formatWhen(date, timezone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date);
}
