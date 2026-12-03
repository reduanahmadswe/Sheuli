import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LuPencil, LuTrash2, LuArrowUp, LuRefreshCw } from 'react-icons/lu';
import api from '../lib/api.js';
import GoogleButton from '../components/GoogleButton.jsx';
import { googleError, googleUrl } from '../lib/google.js';
import { inputToIso, isoToInput } from '../lib/zoned.js';
import { tr, dateLocale } from '../lib/i18n.js';

const RANGES = [
  ['today', tr('Today'), 1],
  ['week', tr('This week'), 7],
  ['month', tr('Upcoming'), 30]
];
const SOURCE_LABEL = { manual: tr('A mode I switched on'), calendar: tr('Calendar events'), schedule: tr('Reply timetable mode') };
const PRIVACY = [
  ['private', tr('Private'), tr('People only hear a general word, like “in a meeting”.')],
  ['busy', tr('Busy / free only'), tr('People only hear that you are busy.')],
  ['public', tr('Public'), tr('Share only what you tick below.')]
];
const BLANK = { id: null, calendarId: '', title: '', start: '', end: '' };

function Card({ title, hint, action, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function Calendar() {
  const [params] = useSearchParams();
  const [account, setAccountInfo] = useState(null);
  const [settings, setSettings] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [events, setEvents] = useState(null);
  const [timezone, setTimezone] = useState('Asia/Dhaka');
  const [calendars, setCalendars] = useState([]);
  const [modes, setModes] = useState([]);
  const [range, setRange] = useState('week');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(() => {
    if (params.get('error')) return { text: googleError(params.get('error')), error: true };
    if (params.get('google') === 'connected') return { text: tr('Google Calendar connected.') };
    return null;
  });

  const fail = (err, fallback = tr('Could not save. Please try again.')) =>
    setNotice({ text: err.response?.data?.error ? tr(err.response.data.error) : fallback, error: true });

  const loadEvents = useCallback(async () => {
    const days = RANGES.find((r) => r[0] === range)[2];
    const now = new Date();
    const from = range === 'today' ? new Date(new Date().setHours(0, 0, 0, 0)) : now;
    const to = range === 'today' ? new Date(new Date().setHours(23, 59, 59, 999)) : new Date(now.getTime() + days * 86400000);
    const [list, state] = await Promise.all([
      api.get('/calendar/events', { params: { from: from.toISOString(), to: to.toISOString(), q: search || undefined } }),
      api.get('/calendar/availability')
    ]);
    setEvents(list.data.events);
    setTimezone(list.data.timezone);
    setAvailability(state.data);
  }, [range, search]);

  const loadAll = useCallback(async () => {
    const [acc, set, mode] = await Promise.all([api.get('/account').catch(() => ({ data: null })), api.get('/settings'), api.get('/settings/modes')]);
    setAccountInfo(acc.data);
    setSettings(set.data);
    setModes(mode.data.modes);
    if (acc.data?.calendar?.connected) {
      api.get('/calendar/calendars').then(({ data }) => setCalendars(data.calendars)).catch((err) => fail(err));
    } else setCalendars([]);
  }, []);

  useEffect(() => {
    loadAll().catch((err) => fail(err, tr('Could not load the calendar.')));
  }, [loadAll]);

  useEffect(() => {
    const timer = setTimeout(() => loadEvents().catch((err) => {
      setEvents([]);
      fail(err, tr('Could not load the calendar.'));
    }), 250);
    return () => clearTimeout(timer);
  }, [loadEvents]);

  const run = async (request, done = tr('Saved')) => {
    setBusy(true);
    try {
      await request();
      await loadEvents();
      setNotice({ text: done });
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = (changes) =>
    run(async () => {
      const { data } = await api.put('/settings', changes);
      setSettings(data);
    });

  const submit = async (e) => {
    e.preventDefault();
    const body = { title: form.title, start: inputToIso(form.start, timezone), end: inputToIso(form.end, timezone), calendarId: form.calendarId || undefined };
    const ok = await run(() => (form.id ? api.patch(`/calendar/events/${encodeURIComponent(form.id)}`, body) : api.post('/calendar/events', body)));
    if (ok) setForm(BLANK);
  };

  const remove = (event) => {
    if (!window.confirm(tr('Delete “{title}”?', { title: event.title || tr('(no title)') }))) return;
    run(() => api.delete(`/calendar/events/${encodeURIComponent(event.id)}`, { params: { calendarId: event.calendarId } }), tr('Deleted'));
  };

  const toggleCalendar = (id) => {
    const ids = calendars.filter((c) => (c.id === id ? !c.selected : c.selected)).map((c) => c.id);
    if (!ids.length) return;
    run(async () => {
      await api.put('/calendar/calendars', { ids });
      setCalendars((list) => list.map((c) => ({ ...c, selected: ids.includes(c.id) })));
    });
  };

  const disconnect = () => {
    if (!window.confirm(tr('Disconnect Google Calendar?'))) return;
    run(async () => {
      await api.delete('/account/calendar');
      await loadAll();
    }, tr('Disconnected'));
  };

  if (!settings) return <p className="animate-pulse text-muted">{notice?.text || tr('Loading…')}</p>;

  const connection = account?.calendar;
  const when = (e) => {
    const day = new Date(e.start).toLocaleDateString(dateLocale, { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short' });
    if (e.allDay) return `${day} · ${tr('All day')}`;
    const time = (iso) => new Date(iso).toLocaleTimeString(dateLocale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' });
    return `${day} · ${time(e.start)} – ${time(e.end)}`;
  };
  const priority = settings.modePriority;
  const raise = (i) => {
    const next = [...priority];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    save({ modePriority: next });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="page-title">{tr('Calendar')}</h1>
      {notice && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
          {notice.text}
        </p>
      )}

      {availability && (
        <Card title={tr('Availability right now')}>
          <p className="flex items-center gap-2 text-lg font-semibold text-ink">
            <span className={`h-3 w-3 rounded-full ${availability.available ? 'bg-emerald-500' : 'bg-saffron'}`} aria-hidden="true" />
            {availability.available ? tr('Available') : availability.source === 'calendar' ? tr('Busy: calendar event') : availability.modeName}
          </p>
          <dl className="mt-3 space-y-1 text-sm text-muted">
            {availability.currentEvent && <div>{tr('Now')}: {availability.currentEvent.title || tr('(no title)')}</div>}
            {availability.sharedAs && <div>{tr('People are told')}: “{availability.sharedAs}”</div>}
            {availability.nextAvailableText && <div>{tr('Free again at')}: {availability.nextAvailableText}</div>}
            {availability.next && <div>{tr('Next')}: {availability.next.title || tr('(no title)')} · {when(availability.next)}</div>}
          </dl>
        </Card>
      )}

      <Card
        title={tr('Google Calendar')}
        hint={connection?.connected ? connection.email : tr('Connect it so replies know when you are busy. Without it, events you add stay in Sheuli.')}
        action={
          connection?.connected && (
            <button type="button" disabled={busy} onClick={() => run(() => api.post('/calendar/sync'), tr('Synced'))} className="btn-ghost px-3" aria-label={tr('Sync now')}>
              <LuRefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          )
        }
      >
        {connection?.connected ? (
          <div className="space-y-3">
            {connection.error && <p className="text-sm text-red-700 dark:text-red-300">{connection.error}</p>}
            {calendars.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="mb-1 text-xs font-semibold text-muted">{tr('Calendars Sheuli may use')}</legend>
                {calendars.map((c) => (
                  <label key={c.id} className="flex min-h-[40px] items-center gap-3 text-sm text-ink">
                    <input type="checkbox" checked={c.selected} disabled={busy} onChange={() => toggleCalendar(c.id)} className="h-4 w-4 accent-orange-600" />
                    {c.name}
                  </label>
                ))}
              </fieldset>
            )}
            <button type="button" disabled={busy} onClick={disconnect} className="btn-secondary px-4">{tr('Disconnect')}</button>
          </div>
        ) : connection?.available ? (
          <GoogleButton href={googleUrl('calendar')} className="sm:!w-auto sm:px-6">{tr('Connect Google Calendar')}</GoogleButton>
        ) : (
          <p className="text-sm text-muted">{tr('Google Calendar is not set up on this server.')}</p>
        )}
      </Card>

      <Card title={tr('Events')}>
        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)} className={`min-h-[40px] rounded-full border px-4 text-sm font-semibold ${range === value ? 'border-saffron bg-saffron/10 text-ink' : 'border-line text-muted'}`}>
              {label}
            </button>
          ))}
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search events')} aria-label={tr('Search events')} className="input sm:ml-auto sm:w-56" />
        </div>
        {!events ? (
          <p className="mt-4 animate-pulse text-sm text-muted">{tr('Loading…')}</p>
        ) : !events.length ? (
          <p className="mt-4 text-sm text-muted">{tr('No events here.')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {events.map((e) => (
              <li key={`${e.calendarId || ''}${e.id}`} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{e.title || tr('(no title)')}</p>
                  <p className="text-xs text-muted">{when(e)}{e.source === 'local' ? ` · ${tr('Saved in Sheuli')}` : ''}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  {e.source === 'google' && !e.allDay && (
                    <button type="button" aria-label={tr('Edit')} onClick={() => setForm({ id: e.id, calendarId: e.calendarId, title: e.title, start: isoToInput(e.start, timezone), end: isoToInput(e.end, timezone) })} className="btn-ghost px-3">
                      <LuPencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" aria-label={tr('Delete')} disabled={busy} onClick={() => remove(e)} className="btn-ghost px-3">
                    <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={submit} className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <h3 className="text-sm font-semibold text-ink sm:col-span-2">{form.id ? tr('Edit event') : tr('New event')}</h3>
          <input value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={tr('Title')} aria-label={tr('Title')} className="input sm:col-span-2" />
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">{tr('Starts')} ({timezone})</span>
            <input type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className="input" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">{tr('Ends')}</span>
            <input type="datetime-local" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className="input" />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={busy || !form.title.trim() || !form.start || !form.end} className="btn-primary px-6">{form.id ? tr('Save') : tr('Add')}</button>
            {form.id && <button type="button" onClick={() => setForm(BLANK)} className="btn-secondary px-4">{tr('Cancel')}</button>}
          </div>
        </form>
      </Card>

      <Card title={tr('Calendar privacy')} hint={tr('Descriptions and guests are never shared.')}>
        <div className="grid gap-2 sm:grid-cols-3">
          {PRIVACY.map(([value, title, text]) => (
            <button key={value} type="button" aria-pressed={settings.calendarPrivacy === value} disabled={busy} onClick={() => save({ calendarPrivacy: value })} className={`rounded-2xl border p-3 text-left ${settings.calendarPrivacy === value ? 'border-saffron bg-saffron/10' : 'border-line hover:border-saffron/50'}`}>
              <span className="block text-sm font-semibold text-ink">{title}</span>
              <span className="mt-1 block text-xs text-muted">{text}</span>
            </button>
          ))}
        </div>
        {settings.calendarPrivacy === 'public' && (
          <div className="mt-3 space-y-1">
            {[['calendarShareTitle', tr('Share event titles')], ['calendarShareLocation', tr('Share event places')]].map(([key, label]) => (
              <label key={key} className="flex min-h-[40px] items-center gap-3 text-sm text-ink">
                <input type="checkbox" checked={settings[key]} disabled={busy} onChange={(e) => save({ [key]: e.target.checked })} className="h-4 w-4 accent-orange-600" />
                {label}
              </label>
            ))}
          </div>
        )}
      </Card>

      <Card title={tr('Which wins?')} hint={tr('When more than one applies, the higher one is used. Normal mode comes last.')}>
        <ol className="divide-y divide-line">
          {priority.map((source, i) => (
            <li key={source} className="flex min-h-[48px] items-center justify-between gap-3 text-sm font-semibold text-ink">
              <span>{i + 1}. {SOURCE_LABEL[source]}</span>
              {i > 0 && (
                <button type="button" disabled={busy} aria-label={tr('Move up')} onClick={() => raise(i)} className="btn-ghost px-3">
                  <LuArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ol>
        <label className="mt-4 block">
          <span className="mb-1 block text-xs font-semibold text-muted">{tr('Mode to use inside the reply timetable (Settings)')}</span>
          <select value={settings.scheduleModeId} disabled={busy} onChange={(e) => save({ scheduleModeId: e.target.value })} className="input">
            <option value="">{tr('None')}</option>
            {modes.map((m) => (
              <option key={m.id} value={m.id}>{tr(m.name)}</option>
            ))}
          </select>
        </label>
      </Card>
    </div>
  );
}
