// "/calendar", "/availability", "/busy" and "/free" in the "Message Yourself"
// chat. Only the owner reads these answers, so event titles are shown here.
// Dependencies are passed in so tests can run it without WhatsApp
// (tests/calendar.test.mjs).
import { parseWhen } from './reminders.js';
import { parseNaturalLanguageEvent } from './services/googleCalendar.js';
import { resolveAvailability, formatTime } from './availability.js';
import { getZonedDayBoundsUtc } from './schedule.js';
import { MODES } from './modes.js';

const DAY_MS = 24 * 3600 * 1000;
const COMMAND = /^\/(calendar|availability|busy|free)(?:\s+([\s\S]*))?$/i;

export function isCalendarCommand(body) {
  return COMMAND.test(String(body || '').trim());
}

// "2h", "30m" at the end of "/busy 2h".
function parseMinutes(text) {
  const m = String(text).trim().match(/^(\d+)\s*(m|min|mins|h|hr|hrs|hour|hours)$/i);
  if (!m) return null;
  const minutes = Number(m[1]) * (m[2].toLowerCase().startsWith('h') ? 60 : 1);
  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

function describe(events, timezone, now) {
  return events
    .map((e, i) => {
      const when = e.allDay
        ? `${e.start.toLocaleDateString('en-US', { timeZone: timezone, weekday: 'short', month: 'short', day: 'numeric' })}, all day`
        : `${formatTime(e.start, timezone, now)} – ${formatTime(e.end, timezone, now)}`;
      return `${i + 1}. ${e.title || '(no title)'} — ${when}`;
    })
    .join('\n');
}

// No reply may start like a command: in "Message yourself" it could be read
// back as one, answered again, and never stop.
const HELP = [
  '*Calendar commands*',
  '/calendar — coming events',
  '/calendar today | week',
  '/calendar add dentist tomorrow 5pm',
  '/calendar edit 2 tomorrow 6pm',
  '/calendar delete 2',
  '/calendar connect',
  '/availability, /busy 1h, /free'
].join('\n');

export async function runCalendarCommand(body, { calendar, getSettings, setSetting, setModeTimer, addLocalEvent, deleteLocalEvent, now = () => new Date() }) {
  const [, name, rest = ''] = String(body).trim().match(COMMAND);
  const command = name.toLowerCase();
  const settings = getSettings();
  const timezone = settings.timezone;
  const at = now();

  if (command === 'busy') {
    const minutes = rest.trim() ? parseMinutes(rest) : 0;
    if (minutes === null) return 'For example: /busy, /busy 30m or /busy 2h';
    setSetting('activeMode', 'dnd');
    setModeTimer('dnd', minutes);
    const until = minutes ? ` until ${formatTime(new Date(at.getTime() + minutes * 60000), timezone, at)}` : '';
    return `Marked busy${until}. Send /free when you are available.`;
  }
  if (command === 'free') {
    setSetting('activeMode', 'normal');
    setModeTimer('normal', 0);
    const state = resolveAvailability(getSettings(), await calendar.eventsForReply(), at);
    if (state.source === 'calendar') return `Your mode is cleared, but your calendar shows you busy until ${formatTime(state.freeAt, timezone, at)}.`;
    return 'You are marked free.';
  }
  if (command === 'availability') {
    const events = await calendar.eventsForReply();
    const state = resolveAvailability(settings, events, at);
    const lines = [];
    if (state.source === 'calendar') lines.push(`Busy (calendar): ${state.event.title || 'event'}, free at ${formatTime(state.freeAt, timezone, at)}`);
    else if (state.source === 'default') lines.push('Available (no active mode or event).');
    else lines.push(`Mode: ${MODES[state.mode]?.name || state.mode} (${state.source === 'manual' ? 'set by you' : 'timetable'})`);
    const next = state.analysis.next;
    if (next) lines.push(`Next: ${next.title || 'event'} at ${formatTime(next.start, timezone, at)}`);
    return lines.join('\n');
  }

  const [sub = '', ...restWords] = rest.trim().split(/\s+/);
  const action = sub.toLowerCase();
  const argument = restWords.join(' ').trim();

  if (action === 'help') return HELP;
  if (action === 'connect') {
    return calendar.connected()
      ? 'Google Calendar is already connected.'
      : 'To connect Google Calendar, open your Sheuli dashboard → Calendar → Connect Google Calendar.';
  }

  try {
    if (action === 'add') {
      if (!argument || !parseWhen(argument, at, timezone)) return 'When? For example: /calendar add dentist tomorrow 5pm';
      const parsed = parseNaturalLanguageEvent(`schedule ${argument}`, at, timezone);
      if (calendar.connected()) {
        await calendar.create({ title: parsed.summary, start: new Date(parsed.startTime), end: new Date(parsed.endTime) });
      } else {
        addLocalEvent(parsed);
      }
      return `Added: ${parsed.summary} — ${parsed.displayDate} at ${parsed.displayTime}${calendar.connected() ? ' (Google Calendar)' : ''}`;
    }

    if (action === 'delete' || action === 'edit') {
      const ids = settings.calendarListIds || [];
      const [number, ...changeWords] = restWords;
      const picked = ids[Number(number) - 1];
      if (!picked) return 'Send /calendar first, then use the number shown. For example: /calendar delete 2';
      const events = await calendar.list({ from: new Date(at.getTime() - DAY_MS), to: new Date(at.getTime() + 60 * DAY_MS) });
      const event = events.find((e) => e.id === picked);
      if (!event) return 'That event is no longer there. Send /calendar again.';

      if (action === 'delete') {
        if (event.source === 'local') deleteLocalEvent(Number(event.id.slice('local:'.length)));
        else await calendar.remove(event.id, event.calendarId);
        return `Deleted: ${event.title}`;
      }

      if (event.source === 'local') return 'Events saved only in Sheuli cannot be edited; delete it and add it again.';
      const change = changeWords.join(' ').trim();
      if (!change) return 'What should change? For example: /calendar edit 2 tomorrow 6pm';
      const when = parseWhen(change, at, timezone);
      if (when) {
        const length = event.end - event.start;
        await calendar.update(event.id, { calendarId: event.calendarId, start: when.at, end: new Date(when.at.getTime() + (event.allDay ? 3600000 : length)) });
        return `Moved: ${event.title} — ${formatTime(when.at, timezone, at)}`;
      }
      await calendar.update(event.id, { calendarId: event.calendarId, title: change.slice(0, 200) });
      return `Renamed to: ${change.slice(0, 200)}`;
    }

    if (!['', 'today', 'week'].includes(action)) return HELP;
    const day = getZonedDayBoundsUtc(at, timezone);
    const to = action === 'today' ? day.endUtc : new Date(day.startUtc.getTime() + (action === 'week' ? 7 : 30) * DAY_MS);
    const events = (await calendar.list({ from: at, to })).slice(0, 15);
    setSetting('calendarListIds', events.map((e) => e.id));
    const heading = action === 'today' ? 'Today' : action === 'week' ? 'Next 7 days' : 'Coming up';
    if (!events.length) return `${heading}: nothing scheduled.`;
    return `*${heading}*\n${describe(events, timezone, at)}`;
  } catch (err) {
    return `Calendar: ${err.message}`;
  }
}
