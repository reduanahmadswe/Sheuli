import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LuLogOut, LuShieldCheck } from 'react-icons/lu';
import api from '../lib/api.js';
import { closeSocket } from '../lib/socket.js';
import { tr, dateLocale } from '../lib/i18n.js';

export const EVENT_LABELS = {
  signup: tr('Signed up'),
  signup_google: tr('Signed up with Google'),
  login: tr('Logged in'),
  login_google: tr('Logged in with Google'),
  login_failed: tr('Wrong password'),
  password_changed: tr('Password changed'),
  password_reset: tr('Password reset by email'),
  reset_requested: tr('Asked for a reset link'),
  email_verified: tr('Email confirmed'),
  logout_all: tr('Logged out on all devices')
};

// "Chrome on Android" from a user agent, roughly.
export function deviceLabel(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  if (!browser && !os) return tr('Unknown device');
  return [browser, os].filter(Boolean).join(` ${tr('on')} `);
}

export const when = (sql) => (sql ? new Date(`${sql.replace(' ', 'T')}Z`).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' }) : '');

export default function SecurityCard() {
  const [data, setData] = useState(null);
  const [asking, setAsking] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/account/security').then(({ data: d }) => setData(d)).catch(() => {});
  }, []);

  const logoutAll = async () => {
    await api.post('/account/logout-all').catch(() => {});
    closeSocket();
    navigate('/login');
    window.location.reload();
  };

  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title flex items-center gap-2">
        <LuShieldCheck className="h-5 w-5 text-accent-strong" aria-hidden="true" />
        {tr('Security')}
      </h2>
      <p className="mt-1.5 text-sm text-muted">{tr('Recent sign ins to your account. If you see one that was not you, change your password and log out everywhere.')}</p>

      {data?.events?.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {data.events.map((e, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <span className={`font-medium ${e.kind === 'login_failed' ? 'text-red-600 dark:text-red-300' : 'text-ink'}`}>{EVENT_LABELS[e.kind] || e.kind}</span>
              <span className="text-xs text-muted">
                {deviceLabel(e.userAgent)} · {e.ip || '—'} · {when(e.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        {!asking ? (
          <button type="button" onClick={() => setAsking(true)} className="btn-secondary px-4">
            <LuLogOut className="h-4 w-4" aria-hidden="true" />
            {tr('Log out on all devices')}
          </button>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl border border-accent/40 bg-saffron/10 p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink">{tr('Every phone and computer logged in to this account, this one too, will need to log in again.')}</p>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={logoutAll} className="btn-primary min-h-[36px] px-3 sm:min-h-[36px]">{tr('Log out everywhere')}</button>
              <button type="button" onClick={() => setAsking(false)} className="btn-secondary min-h-[36px] px-3 sm:min-h-[36px]">{tr('Cancel')}</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
