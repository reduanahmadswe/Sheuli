// Business email (Gmail): new mail and the replies waiting for approval, who
// gets answered how, and what the reply looks like.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../lib/api.js';
import GoogleButton from '../components/GoogleButton.jsx';
import { Card, Notice, errorText } from '../components/ShopCard.jsx';
import { googleError, googleUrl } from '../lib/google.js';
import { tr, dateLocale } from '../lib/i18n.js';

const ACTIONS = [
  ['draft', tr('Write a reply, I approve it')],
  ['auto', tr('Reply automatically')],
  ['ignore', tr('Do not reply')],
  ['block', tr('Block')]
];
const STATUS = { draft: tr('Waiting for approval'), sent: tr('Replied'), sending: tr('Sending'), ignored: tr('No reply') };
const REASONS = {
  auto: tr('Sent automatically'),
  limit: tr('Too many automatic replies, so this one waits for you.'),
  reply_to: tr('The reply address differs from the sender. Check it before sending.'),
  send_failed: tr('Sending failed. Check your Gmail Sent folder before trying again.'),
  ai_failed: tr('The AI could not write a reply. Write it yourself.')
};
const SAMPLE = tr('Hello,\n\nThank you for writing to us. Cotton Panjabi is in stock.\n\nBest regards');

function Mail({ mail, rule, busy, onSend, onDiscard, onRule }) {
  const [reply, setReply] = useState(mail.reply);
  const [open, setOpen] = useState(mail.status === 'draft');
  const editable = mail.status === 'draft' || (open && mail.status === 'ignored');
  return (
    <li className="rounded-xl border border-line p-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{mail.subject || tr('(no subject)')}</span>
          <span className="block truncate text-xs text-muted">{mail.fromName ? `${mail.fromName} · ` : ''}{mail.fromEmail} · {new Date(mail.receivedAt).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${mail.status === 'draft' ? 'bg-saffron/15 text-accent-strong' : 'bg-soft text-muted'}`}>{STATUS[mail.status]}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-soft p-3 text-sm text-ink">{mail.body}</p>
          {REASONS[mail.reason] && <p className="text-xs text-muted">{REASONS[mail.reason]}</p>}
          {editable ? (
            <label className="block">
              <span className="label">{tr('Your reply')}</span>
              <textarea className="input min-h-[140px]" value={reply} maxLength={8000} onChange={(e) => setReply(e.target.value)} />
            </label>
          ) : (
            mail.status === 'sent' && <p className="whitespace-pre-wrap break-words rounded-xl border border-line p-3 text-sm text-ink">{mail.reply}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {editable && <button type="button" disabled={busy || !reply.trim()} onClick={() => onSend(mail.id, reply)} className="btn-primary px-5">{tr('Send')}</button>}
            {mail.status === 'draft' && <button type="button" disabled={busy} onClick={() => onDiscard(mail.id)} className="btn-secondary px-4">{tr('Do not reply')}</button>}
            <label className="ml-auto flex items-center gap-2 text-xs text-muted">
              {tr('This sender')}
              <select className="input !w-auto !py-1.5 text-xs" value={rule || ''} disabled={busy} onChange={(e) => onRule(mail.fromEmail, e.target.value)}>
                <option value="">{tr('Same as everyone')}</option>
                {ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}
    </li>
  );
}

function Rules({ rules, busy, onRule }) {
  const [pattern, setPattern] = useState('');
  const [action, setAction] = useState('block');
  return (
    <Card title={tr('Who gets what')} hint={tr('A rule for one address, or @domain.com for a whole company. Everyone else follows the choice above.')}>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onRule(pattern, action)) setPattern('');
        }}
      >
        <input className="input" aria-label={tr('Email or @domain')} placeholder="name@example.com / @example.com" value={pattern} onChange={(e) => setPattern(e.target.value)} />
        <select className="input sm:!w-auto" aria-label={tr('What to do')} value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="submit" disabled={busy || !pattern.trim()} className="btn-primary px-5">{tr('Add')}</button>
      </form>
      {rules.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {rules.map((r) => (
            <li key={r.pattern} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate font-semibold text-ink">{r.pattern}</span>
              <span className="flex shrink-0 items-center gap-3 text-xs text-muted">
                {ACTIONS.find(([value]) => value === r.action)?.[1]}
                <button type="button" disabled={busy} onClick={() => onRule(r.pattern, '')} className="font-semibold text-accent-strong underline">{tr('Remove')}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Design({ saved, busy, onSave }) {
  const [design, setDesign] = useState(saved);
  const [html, setHtml] = useState('');
  const set = (key) => (e) => setDesign((d) => ({ ...d, [key]: e.target.value }));

  useEffect(() => {
    const timer = setTimeout(() => {
      api.post('/email/preview', { design, body: SAMPLE }).then(({ data }) => setHtml(data.html)).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [design]);

  return (
    <Card title={tr('Email design')} hint={tr('Every reply goes out looking like this. The business name and contact details come from your business profile.')}>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(design);
        }}
      >
        <label>
          <span className="label">{tr('Style')}</span>
          <select className="input" value={design.style} onChange={set('style')}>
            <option value="card">{tr('Designed card')}</option>
            <option value="simple">{tr('Simple text')}</option>
          </select>
        </label>
        <label>
          <span className="label">{tr('Brand colour')}</span>
          <input type="color" className="input h-11 !p-1" value={design.color} onChange={set('color')} />
        </label>
        <label className="sm:col-span-2">
          <span className="label">{tr('Logo link (https)')}</span>
          <input className="input" value={design.logoUrl} onChange={set('logoUrl')} placeholder="https://" />
        </label>
        <label>
          <span className="label">{tr('Signature')}</span>
          <textarea className="input min-h-[80px]" maxLength={400} value={design.signature} onChange={set('signature')} />
        </label>
        <label>
          <span className="label">{tr('Footer note')}</span>
          <textarea className="input min-h-[80px]" maxLength={400} value={design.footer} onChange={set('footer')} />
        </label>
        <div className="sm:col-span-2">
          <span className="label">{tr('Preview')}</span>
          <iframe title={tr('Preview')} sandbox="" srcDoc={html} className="h-80 w-full rounded-xl border border-line bg-white" />
        </div>
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy} className="btn-primary px-6">{tr('Save')}</button>
        </div>
      </form>
    </Card>
  );
}

export default function Email() {
  const [params] = useSearchParams();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(() => {
    if (params.get('error')) return { text: googleError(params.get('error')), error: true };
    if (params.get('google') === 'connected') return { text: tr('Gmail connected.') };
    return null;
  });

  const load = useCallback(() => api.get('/email').then(({ data }) => setInfo(data)), []);
  useEffect(() => {
    const failed = (err) => setNotice({ text: errorText(err), error: true });
    load().catch(failed);
    const timer = setInterval(() => load().catch(() => {}), 60000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (request, done) => {
    setBusy(true);
    try {
      const { data } = await request();
      if (data?.google) setInfo(data);
      else await load();
      setNotice(done ? { text: done } : null);
      return true;
    } catch (err) {
      setNotice({ text: errorText(err), error: true });
      load().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!info) return <p className="animate-pulse text-muted">{notice?.text || tr('Loading…')}</p>;

  const { google, settings, rules, messages, status } = info;
  const setRule = (pattern, action) =>
    run(() => (action ? api.put('/email/rules', { pattern, action }) : api.delete('/email/rules', { params: { pattern } })), tr('Saved'));
  const save = (change) => run(() => api.put('/email/settings', change), tr('Saved'));

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="page-title">{tr('Email')}</h1>
        <p className="page-lede">{tr('Your assistant answers new email from your business information and product list.')}</p>
      </div>
      <Notice notice={notice} />

      <Card title="Gmail" hint={google.connected ? google.email : tr('Only email that arrives after you connect is looked at. Newsletters and no-reply senders are never answered.')}>
        {google.connected ? (
          <div className="space-y-3">
            <label className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
              <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={settings.enabled} disabled={busy} onChange={(e) => save({ enabled: e.target.checked })} />
              {tr('Answer new email')}
            </label>
            <label className="block">
              <span className="label">{tr('When a new email arrives')}</span>
              <select className="input" value={settings.defaultAction} disabled={busy} onChange={(e) => (e.target.value !== 'auto' || window.confirm(tr('Replies will be sent without asking you. Continue?'))) && save({ defaultAction: e.target.value })}>
                {ACTIONS.slice(0, 3).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {status?.error && <p className="text-sm text-red-700 dark:text-red-300">{tr(status.error)}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !settings.enabled} onClick={() => run(() => api.post('/email/check'))} className="btn-secondary px-4">{tr('Check now')}</button>
              <button type="button" disabled={busy} onClick={() => window.confirm(tr('Disconnect Gmail?')) && run(() => api.delete('/account/gmail'), tr('Disconnected'))} className="btn-secondary px-4">{tr('Disconnect')}</button>
            </div>
          </div>
        ) : google.available ? (
          <GoogleButton href={googleUrl('gmail')} className="sm:!w-auto sm:px-6">{tr('Connect Gmail')}</GoogleButton>
        ) : (
          <p className="text-sm text-muted">{tr('Gmail is not set up on this server.')}</p>
        )}
      </Card>

      <Card title={tr('New email')}>
        {messages.length ? (
          <ul className="space-y-2">
            {messages.map((mail) => (
              <Mail
                key={`${mail.id}${mail.status}`}
                mail={mail}
                rule={rules.find((r) => r.pattern === mail.fromEmail)?.action}
                busy={busy}
                onSend={(id, text) => run(() => api.post(`/email/messages/${id}/send`, { text }), tr('Sent'))}
                onDiscard={(id) => run(() => api.post(`/email/messages/${id}/discard`))}
                onRule={setRule}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{tr('No email yet. New email that arrives after you connect Gmail shows up here.')}</p>
        )}
      </Card>

      <Rules rules={rules} busy={busy} onRule={setRule} />
      <Design saved={settings.design} busy={busy} onSave={(design) => save({ design })} />
    </div>
  );
}
