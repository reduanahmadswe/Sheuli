// Broadcast page: write to one customer later, and the follow-up agent.
import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuClock, LuTrash2, LuX } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr, dateLocale } from '../lib/i18n.js';

const FAILED = {
  'window-closed': tr('Not sent: Meta only allows a message within 24 hours of theirs.'),
  'not-connected': tr('Not sent: the channel was not connected.'),
  unavailable: tr('Not sent: this person no longer takes messages.'),
  rejected: tr('Not sent: the channel did not accept it.')
};
const STATUS = { pending: tr('Waiting'), sending: tr('Sending'), sent: tr('Done'), cancelled: tr('Stopped'), failed: tr('Failed') };
const asDate = (value) => new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' });
const who = (row) => row.name || row.number || row.contactId;

function useOverview() {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const load = useCallback(async () => {
    try {
      const { data: next } = await api.get('/follow-ups');
      setData(next);
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Something went wrong. Try again.'), error: true });
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (request, done) => {
    setNotice(null);
    try {
      const { data: patch } = await request();
      setData((prev) => ({ ...prev, ...patch }));
      if (done) setNotice({ text: done });
      return true;
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Could not save.'), error: true });
      return false;
    }
  };
  return { data, notice, run };
}

const Notice = ({ notice }) =>
  notice && (
    <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
      {notice.text}
    </p>
  );

export function ScheduledMessages() {
  const { data, notice, run } = useOverview();
  const [contactId, setContactId] = useState('');
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [name, setName] = useState('');

  if (!data) return notice ? <Notice notice={notice} /> : <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const schedule = async (e) => {
    e.preventDefault();
    const dueAt = due ? new Date(due).toISOString() : '';
    if (await run(() => api.post('/follow-ups/scheduled', { contactId, text, dueAt }), tr('Scheduled.'))) {
      setText('');
      setDue('');
    }
  };
  const keep = async () => {
    const templates = [...data.templates.filter((t) => t.name !== name.trim()), { name, text }];
    if (await run(() => api.put('/follow-ups/templates', { templates }), tr('Saved!'))) setName('');
  };
  const drop = (templateName) => run(() => api.put('/follow-ups/templates', { templates: data.templates.filter((t) => t.name !== templateName) }));

  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr('Message later')}</h1>
      <p className="text-sm text-muted">{tr('Write a reminder to one customer now; it goes out at the time you choose.')}</p>
      <Notice notice={notice} />
      <form onSubmit={schedule} className="card space-y-3 p-4 sm:p-6">
        <label className="block">
          <span className="label">{tr('To')}</span>
          <select className="input" value={contactId} onChange={(e) => setContactId(e.target.value)} required>
            <option value="">{tr('Choose a contact')}</option>
            {data.contacts.map((c) => (
              <option key={c.id} value={c.id}>{`${c.name || c.number || c.id} · ${c.platform}`}</option>
            ))}
          </select>
        </label>
        {data.templates.length > 0 && (
          <div>
            <p className="label">{tr('Saved templates')}</p>
            <ul className="flex flex-wrap gap-2">
              {data.templates.map((t) => (
                <li key={t.name} className="flex items-center rounded-lg bg-soft">
                  <button type="button" onClick={() => setText(t.text)} className="px-3 py-1.5 text-sm font-semibold text-ink">{t.name}</button>
                  <button type="button" onClick={() => drop(t.name)} aria-label={`${tr('Delete template')} ${t.name}`} className="px-2 py-1.5 text-muted hover:text-ink">
                    <LuX className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="block">
          <span className="label">{tr('Message')}</span>
          <textarea className="input resize-y" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('Hi {name}, your order is ready.')} required />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <input className="input max-w-60" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Template name')} aria-label={tr('Template name')} />
          <button type="button" disabled={!name.trim() || !text.trim()} onClick={keep} className="btn-secondary px-4 disabled:opacity-50">{tr('Save as template')}</button>
        </div>
        <label className="block max-w-72">
          <span className="label">{tr('Send at')}</span>
          <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} required />
        </label>
        <button type="submit" className="btn-primary flex items-center gap-2 px-6">
          <LuClock className="h-4 w-4" aria-hidden="true" />
          {tr('Schedule message')}
        </button>
      </form>
      <section className="card p-4 sm:p-6">
        <h2 className="section-title">{tr('Scheduled messages')}</h2>
        {data.scheduled.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('Nothing is scheduled.')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {data.scheduled.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{who(m)}</p>
                  <p className="break-words text-sm text-muted">{m.text}</p>
                  <p className="mt-1 text-xs text-muted">{asDate(m.dueAt)} · {STATUS[m.status] || m.status}</p>
                  {m.status === 'failed' && <p className="text-xs text-red-700 dark:text-red-300">{FAILED[m.error] || FAILED.rejected}</p>}
                </div>
                {m.status === 'pending' && (
                  <button type="button" onClick={() => run(() => api.post(`/follow-ups/scheduled/${m.id}/cancel`))} aria-label={tr('Cancel this message')} className="btn-secondary px-3">
                    <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function FollowUpAgent() {
  const { data, notice, run } = useOverview();
  const [form, setForm] = useState(null);
  useEffect(() => { if (data && !form) setForm(data.settings); }, [data, form]);

  if (!data || !form) return notice ? <Notice notice={notice} /> : <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = (e) => {
    e.preventDefault();
    run(() => api.put('/follow-ups/settings', form), tr('Saved!'));
  };
  const number = (key, label, min, max) => (
    <label className="block">
      <span className="label">{label}</span>
      <input type="number" className="input" min={min} max={max} value={form[key]} onChange={(e) => set(key, e.target.value === '' ? '' : Number(e.target.value))} required />
    </label>
  );

  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr('Follow-up agent')}</h1>
      <p className="text-sm text-muted">{tr('When someone asks about buying and then goes quiet, your assistant sends one polite reminder. At most one a week to the same person, never after STOP, an order, or when you take the chat over.')}</p>
      <Notice notice={notice} />
      {data.approvalMode && <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-sm text-ink">{tr('Approval mode is on, so no follow-up is sent.')}</p>}
      <form onSubmit={save} className="card space-y-4 p-4 sm:p-6">
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          {tr('Send follow-ups')}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {number('afterHours', tr('Hours of silence first'), 2, 72)}
          {number('dailyLimit', tr('At most this many a day'), 1, 50)}
          {number('fromHour', tr('Not before (hour, 0–23)'), 0, 23)}
          {number('toHour', tr('Not after (hour, 1–24)'), 1, 24)}
        </div>
        <label className="block">
          <span className="label">{tr('Anything the follow-up should follow (optional)')}</span>
          <textarea className="input resize-y" rows={3} maxLength={500} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
        </label>
        <p className="text-xs text-muted">{tr('It runs while your assistant is on. Each follow-up uses a little credit. On Messenger and Instagram it must be within 24 hours of their message.')}</p>
        <button type="submit" className="btn-primary flex items-center gap-2 px-6">
          <LuCheck className="h-4 w-4" aria-hidden="true" />
          {tr('Save')}
        </button>
      </form>
      <section className="card p-4 sm:p-6">
        <h2 className="section-title">{tr('Sent follow-ups')}</h2>
        {data.recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('None yet.')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {data.recent.map((f) => (
              <li key={f.id} className="py-3">
                <p className="text-sm font-semibold text-ink">{who(f)}</p>
                <p className="break-words text-sm text-muted">{f.text}</p>
                <p className="mt-1 text-xs text-muted">{asDate(f.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
