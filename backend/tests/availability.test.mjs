// Calendar availability, mode priority, timezones and what contacts may learn.
import assert from 'node:assert/strict';
import { runCases } from './helpers/run.mjs';
import { analyzeEvents, resolveAvailability, publicLabel, availabilityContext, cleanPriority, categorize, formatTime } from '../availability.js';

// 17 December 2026 in Dhaka (UTC+6).
const at = (hhmm, day = 17) => new Date(`2026-12-${day}T${hhmm}:00+06:00`);
const event = (title, from, to, extra = {}) => ({ id: title, title, location: '', start: at(from), end: at(to), allDay: false, busy: true, private: false, ...extra });
const meeting = event('Budget meeting with Rahim', '10:00', '11:00', { location: 'Room 4' });
const sleep = event('Sleep', '12:00', '18:00');
const day = [meeting, sleep];
const settings = { activeMode: 'normal', timezone: 'Asia/Dhaka', calendarPrivacy: 'private' };

await runCases('availability', {
  'a running meeting makes the owner busy until it ends': () => {
    const state = resolveAvailability(settings, day, at('10:30'));
    assert.equal(state.source, 'calendar');
    assert.equal(state.category, 'meeting');
    assert.equal(formatTime(state.freeAt, 'Asia/Dhaka', at('10:30')), '11:00 AM');
  },
  'a sleep event reads as resting': () => {
    const state = resolveAvailability(settings, day, at('14:00'));
    assert.equal(state.category, 'sleep');
    assert.equal(publicLabel(state.event, settings), 'resting');
  },
  'a meeting within the hour is mentioned as coming up': () => {
    const text = availabilityContext(settings, day, at('09:30'));
    assert.match(text, /in a meeting 10:00 AM – 11:00 AM \(starts in 30 min/);
    assert.equal(resolveAvailability(settings, day, at('09:30')).source, 'default');
  },
  'with nothing on, the normal configuration applies': () => {
    assert.equal(resolveAvailability(settings, day, at('19:00')).source, 'default');
    assert.equal(availabilityContext(settings, day, at('19:00')), '');
  },
  'a mode set by hand beats the calendar': () => {
    const state = resolveAvailability({ ...settings, activeMode: 'sleep' }, day, at('10:30'));
    assert.deepEqual([state.source, state.mode], ['manual', 'sleep']);
  },
  'the owner can put the calendar first': () => {
    const state = resolveAvailability({ ...settings, activeMode: 'sleep', modePriority: ['calendar'] }, day, at('10:30'));
    assert.equal(state.source, 'calendar');
  },
  'the timetable mode applies inside its window, below the calendar': () => {
    const timed = { ...settings, mode: 'schedule', scheduleModeId: 'sleep', scheduleStart: '09:00', scheduleEnd: '19:00', scheduleDays: ['Thu'] };
    assert.equal(resolveAvailability(timed, [], at('10:30')).source, 'schedule');
    assert.equal(resolveAvailability(timed, day, at('10:30')).source, 'calendar');
    assert.equal(resolveAvailability(timed, [], at('20:00')).source, 'default');
  },
  'overlapping and back-to-back events are joined': () => {
    const events = [meeting, event('Call', '10:45', '11:30'), event('Lunch', '11:30', '12:15')];
    assert.equal(analyzeEvents(events, at('10:50')).freeAt.getTime(), at('12:15').getTime());
  },
  'free (transparent) events do not make the owner busy': () => {
    assert.equal(analyzeEvents([event('Birthday', '00:00', '23:00', { busy: false })], at('10:00')).current, null);
  },
  'a timed event wins over an all-day one': () => {
    const leave = event('Leave', '00:00', '23:59', { allDay: true });
    const { current, freeAt } = analyzeEvents([leave, meeting], at('10:30'));
    assert.equal(current.title, meeting.title);
    assert.equal(freeAt.getTime(), meeting.end.getTime());
  },
  'times are shown in the owner’s timezone': () => {
    assert.equal(formatTime(new Date('2026-12-17T05:00:00Z'), 'Asia/Dhaka', at('09:00')), '11:00 AM');
    assert.equal(formatTime(new Date('2026-12-17T05:00:00Z'), 'Asia/Kolkata', at('09:00')), '10:30 AM');
    assert.match(formatTime(at('09:00', 18), 'Asia/Dhaka', at('09:00')), /on Fri, Dec 18/);
  },
  'private mode never gives away title or place': () => {
    const text = availabilityContext(settings, day, at('10:30'));
    assert.doesNotMatch(text, /Budget|Rahim|Room 4/);
    assert.equal(publicLabel(meeting, settings), 'in a meeting');
  },
  'busy/free mode says only busy': () => {
    assert.equal(publicLabel(meeting, { calendarPrivacy: 'busy' }), 'busy');
  },
  'public mode shares only what was allowed': () => {
    assert.equal(publicLabel(meeting, { calendarPrivacy: 'public' }), 'in a meeting');
    assert.equal(publicLabel(meeting, { calendarPrivacy: 'public', calendarShareTitle: true }), 'in a meeting ("Budget meeting with Rahim")');
    assert.match(publicLabel(meeting, { calendarPrivacy: 'public', calendarShareLocation: true }), /at Room 4$/);
  },
  'an event marked private in Google stays private in public mode': () => {
    const secret = { ...meeting, private: true };
    assert.equal(publicLabel(secret, { calendarPrivacy: 'public', calendarShareTitle: true, calendarShareLocation: true }), 'in a meeting');
  },
  'sensitive titles are only “busy”': () => {
    assert.equal(categorize('Doctor appointment: therapy'), 'busy');
    assert.equal(categorize('পরীক্ষা'), 'exam');
  },
  'a priority list is completed and cleaned': () => {
    assert.deepEqual(cleanPriority(['calendar', 'x', 'calendar']), ['calendar', 'manual', 'schedule']);
    assert.equal(cleanPriority(['x']), null);
    assert.equal(cleanPriority('manual'), null);
  }
});
