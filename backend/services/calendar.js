// The owner's calendar as this bot sees it: their Google Calendar when it is
// connected (SaaS mode), plus events kept locally by /schedule. Google events
// are cached for a minute and dropped after any change made here; if Google
// cannot be reached, replies carry on with local events and the usual modes.
import config from '../config.js';
import logger from '../logger.js';
import { getDb } from '../db.js';
import { openMasterDb, getCalendarConnection, updateCalendarAccess, setCalendarStatus, setCalendarSelection } from '../master.js';
import { googleConfig, calendarApi, refreshAccessToken, GoogleError } from '../google.js';
import { encryptSecret, decryptSecret } from '../secrets.js';
import { getZonedDayBoundsUtc } from '../schedule.js';
import { getUpcomingEvents } from './googleCalendar.js';

const CACHE_MS = 60 * 1000;
const WINDOW_DAYS = 8;

export class CalendarError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

// An all-day date means local midnight in the owner's timezone.
function localMidnight(dateKey, timezone) {
  return getZonedDayBoundsUtc(new Date(`${dateKey}T12:00:00Z`), timezone).startUtc;
}

// Only what is needed: no description, no attendees.
export function normalizeGoogleEvent(item, calendarId, timezone) {
  if (!item || item.status === 'cancelled') return null;
  const allDay = Boolean(item.start?.date);
  const start = allDay ? localMidnight(item.start.date, timezone) : new Date(item.start?.dateTime);
  const end = allDay ? localMidnight(item.end?.date || item.start.date, timezone) : new Date(item.end?.dateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const declined = (item.attendees || []).some((a) => a.self && a.responseStatus === 'declined');
  return {
    id: item.id,
    calendarId,
    source: 'google',
    title: String(item.summary || '').slice(0, 200),
    location: String(item.location || '').slice(0, 200),
    start,
    end: allDay && end <= start ? new Date(start.getTime() + 24 * 3600 * 1000) : end,
    allDay,
    busy: item.transparency !== 'transparent' && !declined,
    private: item.visibility === 'private' || item.visibility === 'confidential'
  };
}

export function normalizeLocalEvent(row) {
  return {
    id: `local:${row.id}`,
    source: 'local',
    title: row.summary || '',
    location: '',
    start: new Date(row.start_time),
    end: new Date(row.end_time),
    allDay: false,
    busy: true,
    private: false
  };
}

export function createCalendarService({ userId, db, localEvents, timezone = config.timezone, env = process.env, now = () => new Date() }) {
  let cache = null; // { at, key, events }

  const connection = () => (userId ? getCalendarConnection(userId) : null);
  const connected = () => Boolean(googleConfig(env).enabled && connection());

  async function accessToken(force = false) {
    const c = connection();
    if (!c) throw new CalendarError('Google Calendar is not connected.', 409);
    const current = decryptSecret(c.access_token, env);
    if (!force && current && c.expires_at > now().getTime() + 60_000) return current;
    const refresh = decryptSecret(c.refresh_token, env);
    if (!refresh) throw new CalendarError('Please connect Google Calendar again.', 409);
    const cfg = googleConfig(env);
    try {
      const tokens = await refreshAccessToken({ clientId: cfg.clientId, clientSecret: cfg.clientSecret, refreshToken: refresh });
      updateCalendarAccess(userId, {
        accessToken: encryptSecret(tokens.access_token, env),
        expiresAt: now().getTime() + (Number(tokens.expires_in) || 3600) * 1000
      });
      return tokens.access_token;
    } catch (err) {
      if (err.code === 'invalid_grant') throw new CalendarError('Google Calendar access expired. Please connect it again.', 409);
      throw err;
    }
  }

  async function call(method, path, options) {
    try {
      try {
        return await calendarApi(await accessToken(), method, path, options);
      } catch (err) {
        if (!(err instanceof GoogleError) || err.status !== 401) throw err;
        return await calendarApi(await accessToken(true), method, path, options);
      }
    } catch (err) {
      setCalendarStatus(userId, { error: err.message });
      if (err instanceof CalendarError) throw err;
      throw new CalendarError(err.message, err.status === 404 || err.status === 410 ? 404 : 502);
    }
  }

  const calendarPath = (calendarId, eventId) =>
    `/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`;

  function allowedCalendar(calendarId) {
    const selected = connection()?.calendars || ['primary'];
    const id = calendarId || selected[0];
    if (!selected.includes(id)) throw new CalendarError('Sheuli has no access to that calendar. Select it first.', 403);
    return id;
  }

  async function googleEvents({ from, to, query }) {
    const selected = connection()?.calendars || ['primary'];
    const lists = await Promise.all(
      selected.slice(0, 10).map(async (calendarId) => {
        const data = await call('GET', calendarPath(calendarId), {
          // singleEvents expands recurring events into their real instances.
          query: { timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 100, q: query }
        });
        return (data.items || []).map((item) => normalizeGoogleEvent(item, calendarId, timezone)).filter(Boolean);
      })
    );
    setCalendarStatus(userId, { synced: true });
    return lists.flat();
  }

  const locals = (from, to, query) =>
    (localEvents ? localEvents() : getUpcomingEvents(db, 62))
      .map(normalizeLocalEvent)
      .filter((e) => e.end > from && e.start < to && (!query || e.title.toLowerCase().includes(query.toLowerCase())));

  async function list({ from, to, query = '' }) {
    const google = connected() ? await googleEvents({ from, to, query }) : [];
    return [...google, ...locals(from, to, query)].sort((a, b) => a.start - b.start);
  }

  return {
    connected,
    connection,
    invalidate() {
      cache = null;
    },
    list,
    // For replies: never throws.
    async eventsForReply() {
      const at = now();
      const from = new Date(at.getTime() - 24 * 3600 * 1000);
      const to = new Date(at.getTime() + WINDOW_DAYS * 24 * 3600 * 1000);
      if (!connected()) return locals(from, to);
      const key = connection().calendars.join('|') + connection().connected_at;
      if (cache && cache.key === key && at.getTime() - cache.at < CACHE_MS) {
        return [...cache.events, ...locals(from, to)];
      }
      try {
        const events = await googleEvents({ from, to });
        cache = { at: at.getTime(), key, events };
        return [...events, ...locals(from, to)];
      } catch (err) {
        cache = null;
        logger.warn({ err: err.message }, 'Calendar unavailable; replying without Google events');
        return locals(from, to);
      }
    },
    async calendars() {
      const data = await call('GET', '/users/me/calendarList', { query: { maxResults: 100 } });
      const selected = connection().calendars;
      return (data.items || []).map((c) => ({
        id: c.primary ? 'primary' : c.id,
        name: c.summaryOverride || c.summary || c.id,
        primary: Boolean(c.primary),
        writable: ['owner', 'writer'].includes(c.accessRole),
        selected: selected.includes(c.primary ? 'primary' : c.id)
      }));
    },
    selectCalendars(ids) {
      const clean = [...new Set((ids || []).map(String).filter((s) => s && s.length < 300))].slice(0, 10);
      if (!clean.length) throw new CalendarError('Choose at least one calendar.', 400);
      setCalendarSelection(userId, clean);
      cache = null;
      return clean;
    },
    async create({ title, start, end, location = '', calendarId }) {
      const id = allowedCalendar(calendarId);
      const item = await call('POST', calendarPath(id), {
        body: { summary: title, location: location || undefined, start: { dateTime: start.toISOString(), timeZone: timezone }, end: { dateTime: end.toISOString(), timeZone: timezone } }
      });
      cache = null;
      return normalizeGoogleEvent(item, id, timezone);
    },
    async update(eventId, { title, start, end, location, calendarId }) {
      const id = allowedCalendar(calendarId);
      const body = {};
      if (title !== undefined) body.summary = title;
      if (location !== undefined) body.location = location;
      if (start) body.start = { dateTime: start.toISOString(), timeZone: timezone, date: null };
      if (end) body.end = { dateTime: end.toISOString(), timeZone: timezone, date: null };
      const item = await call('PATCH', calendarPath(id, eventId), { body });
      cache = null;
      return normalizeGoogleEvent(item, id, timezone);
    },
    async remove(eventId, calendarId) {
      const id = allowedCalendar(calendarId);
      await call('DELETE', calendarPath(id, eventId));
      cache = null;
    }
  };
}

let instance = null;

// The service for this process (a tenant bot reads its tokens from the master DB).
export function calendarService() {
  if (!instance) {
    const userId = config.tenantMode && config.tenantId && config.masterDbPath ? config.tenantId : null;
    if (userId) openMasterDb(config.masterDbPath);
    instance = createCalendarService({ userId, db: getDb() });
  }
  return instance;
}
