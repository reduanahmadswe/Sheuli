// Google Calendar (against a fake Google), token handling, user isolation and
// the self-chat calendar commands. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-calendar-'));
process.env.STORAGE_DIR = tmp;
process.env.OPENAI_API_KEY = 'test';

const master = await import('../master.js');
master.openMasterDb(path.join(tmp, 'master.db'));
const { encryptSecret, decryptSecret } = await import('../secrets.js');
const google = await import('../google.js');
const { createCalendarService } = await import('../services/calendar.js');
const { runCalendarCommand, isCalendarCommand } = await import('../calendarCommands.js');
const { cleanEventInput } = await import('../eventInput.js');

const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) };
const now = () => new Date('2026-12-17T09:00:00+06:00');

const calls = [];
let items = [];
let offline = false;
let expiredOnce = false;
const json = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status });
google.setFetch(async (url, options = {}) => {
  const u = new URL(url);
  calls.push({ url: u, method: options.method || 'GET', auth: options.headers?.Authorization, body: options.body });
  if (u.hostname === 'oauth2.googleapis.com') return json(200, { access_token: 'fresh-token', expires_in: 3600 });
  if (offline) throw new Error('network down');
  if (expiredOnce) {
    expiredOnce = false;
    return json(401, { error: { message: 'expired' } });
  }
  if (options.method === 'DELETE') return json(204);
  if (options.method === 'POST' || options.method === 'PATCH') {
    const body = JSON.parse(options.body);
    return json(200, { id: 'new', summary: body.summary || 'Dentist', start: body.start || items[0].start, end: body.end || items[0].end });
  }
  return json(200, { items });
});

const timed = (id, summary, from, to, extra = {}) => ({ id, summary, start: { dateTime: from }, end: { dateTime: to }, ...extra });
const connect = (userId, token, expiresAt = now().getTime() + 3600_000) =>
  master.saveCalendarConnection(userId, {
    googleEmail: `u${userId}@example.com`,
    accessToken: encryptSecret(token, env),
    refreshToken: encryptSecret(`refresh-${userId}`, env),
    expiresAt,
    scope: 'calendar.events'
  });
const service = (userId) => createCalendarService({ userId, localEvents: () => [], timezone: 'Asia/Dhaka', env, now });
const reset = () => { calls.length = 0; offline = false; items = [timed('a', 'Meeting', '2026-12-17T10:00:00+06:00', '2026-12-17T11:00:00+06:00', { description: 'secret agenda', attendees: [{ email: 'x@y.z' }] })]; };

connect(1, 'token-1');
connect(2, 'token-2');

await runCases('calendar', {
  'tokens are encrypted at rest and tampering is rejected': () => {
    const row = master.getCalendarConnection(1);
    assert.doesNotMatch(row.access_token + row.refresh_token, /token-1|refresh-1/);
    assert.equal(decryptSecret(row.refresh_token, env), 'refresh-1');
    assert.equal(decryptSecret(row.refresh_token, { TOKEN_ENCRYPTION_KEY: 'cd'.repeat(32) }), null);
    assert.equal(decryptSecret(`${row.refresh_token.slice(0, -4)}AAAA`, env), null);
  },
  'events are read with recurrences expanded and only needed fields kept': async () => {
    reset();
    const [event] = await service(1).eventsForReply();
    assert.equal(event.title, 'Meeting');
    assert.equal('description' in event || 'attendees' in event, false);
    assert.equal(calls[0].url.searchParams.get('singleEvents'), 'true');
  },
  'each user only ever uses their own token': async () => {
    reset();
    await service(2).eventsForReply();
    assert.deepEqual(calls.map((c) => c.auth), ['Bearer token-2']);
  },
  'cancelled, declined and free events are handled': async () => {
    reset();
    items = [
      { id: 'c', status: 'cancelled' },
      timed('d', 'Declined', '2026-12-17T10:00:00+06:00', '2026-12-17T11:00:00+06:00', { attendees: [{ self: true, responseStatus: 'declined' }] }),
      { id: 'e', summary: 'Holiday', start: { date: '2026-12-17' }, end: { date: '2026-12-18' }, transparency: 'transparent' }
    ];
    const events = await service(1).eventsForReply();
    assert.deepEqual(events.map((e) => [e.id, e.busy]).sort(), [['d', false], ['e', false]]);
    const holiday = events.find((e) => e.id === 'e');
    assert.equal(holiday.start.toISOString(), '2026-12-16T18:00:00.000Z');
    assert.equal(holiday.allDay, true);
  },
  'the cache is dropped after a change': async () => {
    reset();
    const s = service(1);
    await s.eventsForReply();
    await s.eventsForReply();
    assert.equal(calls.length, 1);
    await s.remove('a');
    await s.eventsForReply();
    assert.equal(calls.length, 3);
  },
  'events can be created and edited': async () => {
    reset();
    const s = service(1);
    const made = await s.create({ title: 'Dentist', start: new Date('2026-12-18T17:00:00+06:00'), end: new Date('2026-12-18T18:00:00+06:00') });
    assert.equal(made.title, 'Dentist');
    const edited = await s.update('new', { title: 'Dentist 2' });
    assert.equal(edited.title, 'Dentist 2');
    assert.deepEqual(calls.map((c) => c.method), ['POST', 'PATCH']);
  },
  'a calendar that was not selected cannot be written to': async () => {
    await assert.rejects(service(1).remove('a', 'someone-else@example.com'), /no access/);
  },
  'an expired token is refreshed and saved encrypted': async () => {
    reset();
    connect(3, 'old', now().getTime() - 1000);
    await service(3).eventsForReply();
    assert.equal(calls.at(-1).auth, 'Bearer fresh-token');
    assert.equal(decryptSecret(master.getCalendarConnection(3).access_token, env), 'fresh-token');
  },
  'a rejected token is retried once': async () => {
    reset();
    expiredOnce = true;
    const events = await service(1).eventsForReply();
    assert.equal(events.length, 1);
  },
  'when Google is down, replies carry on without it': async () => {
    reset();
    offline = true;
    assert.deepEqual(await service(1).eventsForReply(), []);
    assert.match(master.getCalendarConnection(1).last_error, /network down/);
  },
  'without a connection nothing is sent to Google': async () => {
    reset();
    master.deleteCalendarConnection(2);
    assert.deepEqual(await service(2).eventsForReply(), []);
    assert.equal(calls.length, 0);
  },
  'dashboard event input is checked': () => {
    assert.match(cleanEventInput({}).error, /title/);
    assert.match(cleanEventInput({ title: 'x', start: '2026-12-17T10:00:00Z', end: '2026-12-17T09:00:00Z' }).error, /after/);
    assert.match(cleanEventInput({}, { partial: true }).error, /Nothing/);
    assert.ok(cleanEventInput({ title: 'x' }, { partial: true }).value);
  },
  'self-chat commands add, list, delete and set busy': async () => {
    reset();
    const store = { timezone: 'Asia/Dhaka', activeMode: 'normal' };
    const deps = { calendar: service(1), getSettings: () => store, setSetting: (k, v) => { store[k] = v; }, setModeTimer: () => {}, addLocalEvent: () => {}, deleteLocalEvent: () => {}, now };
    assert.equal(isCalendarCommand('/calendar week'), true);
    assert.equal(isCalendarCommand('/class'), false);
    assert.match(await runCalendarCommand('/calendar add dentist tomorrow 5pm', deps), /Added: Dentist.*5:00 PM/);
    assert.match(await runCalendarCommand('/calendar today', deps), /1\. Meeting — 10:00 AM – 11:00 AM/);
    assert.match(await runCalendarCommand('/calendar delete 1', deps), /Deleted: Meeting/);
    assert.match(await runCalendarCommand('/busy 1h', deps), /Marked busy until 10:00 AM/);
    assert.equal(store.activeMode, 'dnd');
    assert.match(await runCalendarCommand('/availability', deps), /Do Not Disturb|DND/);
    await runCalendarCommand('/free', deps);
    assert.equal(store.activeMode, 'normal');
  }
});
master.closeMasterDb();
