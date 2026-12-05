import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuMegaphone, LuSend, LuSquare, LuUserX, LuSettings2, LuTriangleAlert, LuChevronDown } from 'react-icons/lu';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { tr, dateLocale } from '../lib/i18n.js';
import { ChannelMark } from '../components/ChannelBadge.jsx';
import { ScheduledMessages, FollowUpAgent } from '../components/CustomerFollowUps.jsx';
import CommentReplies from '../components/CommentReplies.jsx';

const TARGETS = [
  { id: 'all', name: tr('All channels') },
  { id: 'whatsapp', name: 'WhatsApp' },
  { id: 'messenger', name: 'Messenger', meta: true },
  { id: 'instagram', name: 'Instagram', meta: true },
  { id: 'telegram', name: 'Telegram' }
];
const targetName = (id) => TARGETS.find((t) => t.id === id)?.name || id;

const DAY_CHOICES = [
  { value: 0, label: tr('Everyone') },
  { value: 30, label: tr('Messaged in the last 30 days') },
  { value: 90, label: tr('Messaged in the last 90 days') },
  { value: 365, label: tr('Messaged in the last year') }
];

const STATUS = {
  sending: { text: tr('Sending'), cls: 'bg-saffron/15 text-accent-strong' },
  waiting: { text: tr('Waiting'), cls: 'bg-yellow-500/15 text-yellow-800 dark:text-yellow-200' },
  done: { text: tr('Done'), cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  cancelled: { text: tr('Stopped'), cls: 'bg-line text-muted' }
};
const WAIT_NOTE = {
  'daily-limit': tr('Daily limit reached. The rest goes out automatically over the next day.'),
  'not-connected': tr('Waiting for the channel to connect again.')
};

const when = (sql) => (sql ? new Date(`${sql.replace(' ', 'T')}Z`).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' }) : '');

function personalize(text, name) {
  return text
    .replace(/\{\s*name\s*\}/gi, name)
    .replace(/[ \t]+([,!?।.])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function Progress({ b }) {
  const done = b.sent + b.failed + b.skipped;
  const pct = b.total ? Math.round((done / b.total) * 100) : 0;
  return (
    <div>
      <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted">
        {tr('{sent} of {total} sent', { sent: b.sent, total: b.total })}
        {b.failed > 0 && ` · ${tr('{n} failed', { n: b.failed })}`}
        {b.skipped > 0 && ` · ${tr('{n} skipped', { n: b.skipped })}`}
      </p>
    </div>
  );
}

function BroadcastNow() {
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [platform, setPlatform] = useState('all');
  const [days, setDays] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [limit, setLimit] = useState('');
  const [footer, setFooter] = useState('');
  const [optedOut, setOptedOut] = useState([]);
  const [showOptedOut, setShowOptedOut] = useState(false);

  const load = useCallback(async () => {
    const [{ data: d }, { data: o }] = await Promise.all([api.get('/broadcasts', { params: { days } }), api.get('/broadcasts/opted-out')]);
    setData(d);
    setOptedOut(o.contacts);
    setLimit((v) => v || String(d.settings.dailyLimit));
    setFooter((v) => v || d.settings.footer);
  }, [days]);

  useEffect(() => {
    load().catch(() => setNotice({ text: tr('Could not load broadcasts.'), error: true }));
  }, [load]);

  useEffect(() => {
    const socket = getSocket();
    const refresh = () => load().catch(() => {});
    socket.on('broadcast:updated', refresh);
    return () => socket.off('broadcast:updated', refresh);
  }, [load]);

  const count = data ? data.audience[platform] : 0;
  const active = data?.broadcasts.find((b) => b.status === 'sending' || b.status === 'waiting');
  const offline = data && TARGETS.slice(1).some((t) => (platform === 'all' || platform === t.id) && !data.connected[t.id] && data.audience[t.id] > 0);
  const preview = useMemo(() => {
    const body = personalize(text || tr('Your message'), 'Rina');
    return data?.settings.footer ? `${body}\n\n${data.settings.footer}` : body;
  }, [text, data]);
  // About 14 seconds a message on average, and the daily limit.
  const minutes = Math.max(1, Math.round((Math.min(count, data?.settings.dailyLimit || count) * 14) / 60));

  const flash = (t, error = false) => setNotice({ text: t, error });

  const send = async () => {
    setBusy(true);
    try {
      await api.post('/broadcasts', { text, platform, days });
      setText('');
      setConfirming(false);
      flash(tr('Broadcast started. Messages go out one by one.'));
      await load();
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not start the broadcast.'), true);
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  const stop = async (id) => {
    try {
      await api.post(`/broadcasts/${id}/cancel`);
      flash(tr('Broadcast stopped.'));
      await load();
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not stop it.'), true);
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await api.put('/broadcasts/settings', { dailyLimit: Number(limit), footer });
      flash(tr('Saved'));
      await load();
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save. Please try again.'), true);
    }
  };

  const allowAgain = async (contactId) => {
    await api.post('/broadcasts/opt-out', { contactId, optedOut: false }).catch(() => {});
    load().catch(() => {});
  };

  if (!data) return <p className="animate-pulse text-muted">{notice?.text || tr('Loading…')}</p>;

  return (
    <div className="max-w-5xl space-y-4">
      <header>
        <h1 className="page-title flex items-center gap-2">
          <LuMegaphone className="h-6 w-6 text-accent-strong" aria-hidden="true" />
          {tr('Broadcast')}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {tr('Send one message, like an offer or a notice, to your contacts. It goes out slowly, one by one, so your number stays safe. Anyone can reply STOP to never get one again.')}
        </p>
      </header>

      {notice && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
          {notice.text}
        </p>
      )}

      <section className="card p-4 sm:p-6">
        <h2 className="section-title">{tr('New broadcast')}</h2>
        {active ? (
          <p className="mt-3 text-sm text-muted">{tr('A broadcast is going out now. You can write the next one when it has finished, or stop it below.')}</p>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="bc-text" className="label">{tr('Message')}</label>
                <button type="button" onClick={() => setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}{name}`)} className="text-xs font-semibold text-accent-strong hover:underline">
                  {tr('+ Add their name')}
                </button>
              </div>
              <textarea
                id="bc-text"
                rows={5}
                maxLength={data.maxText}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="input min-h-[120px] py-3"
                placeholder={tr('Hi {name}, this week 20% off on all sarees! Reply to order.')}
              />
              <p className="mt-1 text-right text-xs tabular-nums text-muted">{text.length} / {data.maxText}</p>
            </div>

            <div>
              <p className="label" id="bc-where">{tr('Send on')}</p>
              <div role="group" aria-labelledby="bc-where" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {TARGETS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={platform === t.id}
                    onClick={() => {
                      setPlatform(t.id);
                      setConfirming(false);
                    }}
                    className={`flex min-h-[64px] items-center gap-2.5 rounded-xl border px-3 text-left transition ${t.id === 'all' ? 'col-span-2 sm:col-span-1' : ''} ${
                      platform === t.id ? 'border-accent/60 bg-saffron/10' : 'border-line hover:border-muted/40'
                    }`}
                  >
                    {t.id === 'all' ? <LuMegaphone className="h-6 w-6 shrink-0 text-accent-strong" aria-hidden="true" /> : <ChannelMark channel={t.name} size={26} />}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{t.name}</span>
                      <span className="block text-xs tabular-nums text-muted">{tr('{n} people', { n: data.audience[t.id] })}</span>
                    </span>
                  </button>
                ))}
              </div>
              {(platform === 'all' || TARGETS.find((t) => t.id === platform)?.meta) && (
                <p className="mt-2 text-xs text-muted">{tr('Messenger and Instagram: Meta allows it only for people who messaged you in the last 24 hours, so only they are counted.')}</p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">{tr('Who')}</span>
                <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="input">
                  {DAY_CHOICES.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <p className="label">{tr('Preview')}</p>
              <div className="max-w-sm whitespace-pre-wrap rounded-2xl rounded-tl-md bg-emerald-50 px-4 py-3 text-sm text-ink shadow-card dark:bg-emerald-900/30">{preview}</div>
              <p className="mt-1.5 text-xs text-muted">{tr('Groups, blocked contacts and people who said STOP are left out.')}</p>
            </div>

            {offline && (
              <p className="flex items-start gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-800 dark:text-yellow-200">
                <LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {tr('A channel is not connected. Messages for it will wait until it is connected again.')}
              </p>
            )}

            {!confirming ? (
              <button type="button" disabled={!text.trim() || count === 0} onClick={() => setConfirming(true)} className="btn-primary px-6">
                <LuSend className="h-4 w-4" aria-hidden="true" />
                {tr('Send to {n} people', { n: count })}
              </button>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-saffron/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-ink">
                  {tr('Send this to {n} people? It takes about {m} minutes; at most {limit} go out per day.', { n: count, m: minutes, limit: data.settings.dailyLimit })}
                </p>
                <div className="flex shrink-0 gap-2">
                  <button type="button" disabled={busy} onClick={send} className="btn-primary min-h-[36px] px-4 sm:min-h-[36px]">{busy ? tr('Please wait…') : tr('Yes, send')}</button>
                  <button type="button" onClick={() => setConfirming(false)} className="btn-secondary min-h-[36px] px-3 sm:min-h-[36px]">{tr('Cancel')}</button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="card p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="section-title">{tr('Sent broadcasts')}</h2>
          <p className="text-xs text-muted">{tr('{sent} of {limit} sent in the last 24 hours', { sent: data.sentToday, limit: data.settings.dailyLimit })}</p>
        </div>
        {data.broadcasts.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('No broadcasts yet.')}</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.broadcasts.map((b) => (
              <li key={b.id} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap text-sm text-ink">{b.text}</p>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[b.status]?.cls || 'bg-line text-muted'}`}>{STATUS[b.status]?.text || b.status}</span>
                </div>
                <div className="mt-3">
                  <Progress b={b} />
                </div>
                {b.status === 'waiting' && WAIT_NOTE[b.note] && <p className="mt-1 text-xs text-yellow-800 dark:text-yellow-200">{WAIT_NOTE[b.note]}</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted">
                    {when(b.createdAt)} · {targetName(b.platform)}
                  </p>
                  {(b.status === 'sending' || b.status === 'waiting') && (
                    <button type="button" onClick={() => stop(b.id)} className="btn-secondary min-h-[32px] px-3 text-xs sm:min-h-[32px]">
                      <LuSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      {tr('Stop')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-4 sm:p-6">
        <button type="button" onClick={() => setShowOptedOut((v) => !v)} aria-expanded={showOptedOut} className="flex w-full items-center justify-between gap-2 text-left">
          <span className="section-title flex items-center gap-2">
            <LuUserX className="h-5 w-5 text-muted" aria-hidden="true" />
            {tr('Said STOP')} ({optedOut.length})
          </span>
          <LuChevronDown className={`h-4 w-4 text-muted transition-transform ${showOptedOut ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {showOptedOut && (
          <div className="mt-3">
            {optedOut.length === 0 ? (
              <p className="text-sm text-muted">{tr('Nobody yet.')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {optedOut.map((c) => (
                  <li key={c.contactId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <span className="text-ink">{c.name || c.number || c.contactId}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-muted">{when(c.optedOutAt)}</span>
                      <button
                        type="button"
                        onClick={() => window.confirm(tr('Only do this if they asked to get broadcasts again. Continue?')) && allowAgain(c.contactId)}
                        className="text-xs font-semibold text-accent-strong hover:underline"
                      >
                        {tr('Allow again')}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="card p-4 sm:p-6">
        <button type="button" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings} className="flex w-full items-center justify-between gap-2 text-left">
          <span className="section-title flex items-center gap-2">
            <LuSettings2 className="h-5 w-5 text-muted" aria-hidden="true" />
            {tr('Broadcast settings')}
          </span>
          <LuChevronDown className={`h-4 w-4 text-muted transition-transform ${showSettings ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {showSettings && (
          <form onSubmit={saveSettings} className="mt-4 space-y-4">
            <label className="block">
              <span className="label">{tr('Most messages per day')}</span>
              <input type="number" min="1" max="1000" value={limit} onChange={(e) => setLimit(e.target.value)} className="input sm:w-40" />
              <span className="mt-1 block text-xs text-muted">{tr('Keep it low on a new WhatsApp number. Sending too many at once can get a number banned.')}</span>
            </label>
            <label className="block">
              <span className="label">{tr('Stop line at the end of every broadcast')}</span>
              <input value={footer} maxLength={200} onChange={(e) => setFooter(e.target.value)} className="input" />
              <span className="mt-1 block text-xs text-muted">{tr('It must mention STOP.')}</span>
            </label>
            <button type="submit" className="btn-primary px-6">{tr('Save')}</button>
          </form>
        )}
      </section>
    </div>
  );
}

const TABS = [
  { id: 'now', label: tr('Send now'), View: BroadcastNow },
  { id: 'later', label: tr('Message later'), View: ScheduledMessages },
  { id: 'followup', label: tr('Follow-up agent'), View: FollowUpAgent },
  { id: 'comments', label: tr('Comments'), View: CommentReplies }
];

export default function Broadcast() {
  const [tab, setTab] = useState('now');
  const { View } = TABS.find((t) => t.id === tab);
  return (
    <div className="space-y-4">
      <nav aria-label={tr('Broadcast sections')} className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${tab === t.id ? 'bg-accent text-white' : 'bg-soft text-muted hover:bg-line hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <View />
    </div>
  );
}
