import { useCallback, useEffect, useState } from 'react';
import { LuBellRing, LuCircleCheck, LuCircleAlert, LuSend } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { when } from './SecurityCard.jsx';

function Check({ ok, label, hint }) {
  const Icon = ok ? LuCircleCheck : LuCircleAlert;
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ok ? 'text-emerald-600' : 'text-yellow-600'}`} aria-hidden="true" />
      <span>
        <span className="text-ink">{label}</span>
        {!ok && hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </li>
  );
}

// Problems the server noticed (a bot that keeps crashing…), where alerts go,
// and the security settings that live in the server's .env.
export default function AdminAlerts({ flash, onSeen }) {
  const [data, setData] = useState(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/admin/alerts');
      setData(d);
      if (d.unseen > 0) {
        await api.post('/admin/alerts/seen');
        onSeen?.();
      }
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not load alerts'), true);
    }
  }, [flash, onSeen]);

  useEffect(() => {
    load();
  }, [load]);

  const test = async () => {
    setTesting(true);
    try {
      const { data: d } = await api.post('/admin/alerts/test');
      flash(d.delivered.length ? tr('Test alert sent to: {list}', { list: d.delivered.join(', ') }) : tr('Saved here only: no Telegram or email set up.'), !d.delivered.length);
      load();
    } finally {
      setTesting(false);
    }
  };

  if (!data) return <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>;

  return (
    <div className="space-y-4">
      <section className="card p-4 sm:p-6">
        <h2 className="section-title">{tr('Server checks')}</h2>
        <ul className="mt-2 divide-y divide-line">
          <Check ok={data.channels.telegram} label={tr('Alerts to Telegram')} hint={tr('Set ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID in the server .env.')} />
          <Check ok={data.channels.email} label={tr('Alerts by email')} hint={tr('Set SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM in the server .env (ALERT_EMAIL is optional).')} />
          <Check ok={data.mail.enabled} label={tr('Password reset and email confirmation emails')} hint={tr('Needs the same SMTP settings. Until then, make reset links from a user’s Security panel.')} />
          <Check ok={data.https.secure} label={tr('This page is on HTTPS')} hint={tr('Add a certificate in nginx (certbot), then set FORCE_HTTPS=true.')} />
        </ul>
        <p className="mt-3 text-xs text-muted">
          {tr('Free trial: {points} points, once per email, device and browser; at most {n} per internet connection in {days} days.', {
            points: data.trial.points.toLocaleString('en-IN'),
            n: data.trial.perIp || '∞',
            days: data.trial.ipDays
          })}
        </p>
        <button type="button" onClick={test} disabled={testing} className="btn-secondary mt-4 px-4">
          <LuSend className="h-4 w-4" aria-hidden="true" />
          {testing ? tr('Please wait…') : tr('Send a test alert')}
        </button>
      </section>

      <section className="card p-4 sm:p-6">
        <h2 className="section-title flex items-center gap-2">
          <LuBellRing className="h-5 w-5 text-accent-strong" aria-hidden="true" />
          {tr('Alerts')}
        </h2>
        {data.alerts.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('No alerts. Everything is running.')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {data.alerts.map((a) => (
              <li key={a.id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    {!a.seen && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-accent" aria-label={tr('New')} />}
                    {a.title}
                  </p>
                  <span className="text-xs text-muted">{when(a.createdAt)}</span>
                </div>
                {a.body && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{a.body}</p>}
                <p className="mt-1 text-[11px] text-muted">{a.delivered.length ? tr('Sent to: {list}', { list: a.delivered.join(', ') }) : tr('Saved here only')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
