import { useEffect, useState } from 'react';
import { LuGift, LuLogOut, LuKeyRound, LuMailCheck, LuCopy, LuUsers } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { EVENT_LABELS, deviceLabel, when } from './SecurityCard.jsx';
import { ACTION_LABELS } from './AdminActivity.jsx';

const BUTTON =
  'inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-line bg-card px-3 text-xs font-semibold text-ink transition hover:border-saffron/50 hover:bg-soft disabled:opacity-50';

export const TRIAL_LABEL = {
  granted: tr('Free trial given'),
  legacy: tr('Free trial given'),
  pending: tr('Free trial waits for email'),
  none: '',
  blocked: tr('No free trial')
};
export const WHY = {
  device: tr('same device'),
  browser: tr('same browser'),
  network: tr('same network'),
  email: tr('same email'),
  disposable: tr('throwaway email'),
  admin: tr('turned off by admin')
};

// What a super admin needs to judge one account: where it signed up from,
// other accounts on the same device or network, its logins and what admins did.
export default function AdminUserSecurity({ account, flash, onChange }) {
  const [info, setInfo] = useState(null);
  const [link, setLink] = useState(null);

  const load = () =>
    api
      .get(`/admin/users/${account.id}`)
      .then(({ data }) => setInfo(data.security))
      .catch(() => flash(tr('Could not load the details'), true));

  useEffect(() => {
    load();
  }, [account.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (request, done) => {
    try {
      const { data } = await request();
      flash(done);
      onChange?.();
      load();
      return data;
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not do that'), true);
      return null;
    }
  };

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(tr('Copied'));
    } catch {
      flash(tr('Copy it by hand'), true);
    }
  };

  const canGiveTrial = account.trialStatus === 'blocked' || account.trialStatus === 'pending';

  return (
    <div className="space-y-4 rounded-xl border border-line bg-soft/50 p-3 sm:p-4">
      <div className="flex flex-wrap gap-2">
        {canGiveTrial && (
          <button type="button" className={BUTTON} onClick={() => act(() => api.post(`/admin/users/${account.id}/trial`), tr('Free trial given'))}>
            <LuGift className="h-3.5 w-3.5" /> {tr('Give free trial')}
          </button>
        )}
        {!account.emailVerified && (
          <button type="button" className={BUTTON} onClick={() => act(() => api.post(`/admin/users/${account.id}/verify-email`), tr('Email marked as confirmed'))}>
            <LuMailCheck className="h-3.5 w-3.5" /> {tr('Mark email confirmed')}
          </button>
        )}
        <button type="button" className={BUTTON} onClick={() => window.confirm(tr('Log {email} out on every device?', { email: account.email })) && act(() => api.post(`/admin/users/${account.id}/logout-all`), tr('Logged out everywhere'))}>
          <LuLogOut className="h-3.5 w-3.5" /> {tr('Log out everywhere')}
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={async () => {
            const data = await act(() => api.post(`/admin/users/${account.id}/reset-link`), tr('Reset link made'));
            if (data?.url) setLink(data);
          }}
        >
          <LuKeyRound className="h-3.5 w-3.5" /> {tr('Password reset link')}
        </button>
      </div>

      {link && (
        <div className="rounded-xl border border-accent/40 bg-saffron/10 p-3 text-xs text-ink">
          <p className="mb-2">{tr('Send this to the user (WhatsApp, SMS). It works once, for {n} minutes.', { n: link.expiresInMinutes })}</p>
          <div className="flex gap-2">
            <input readOnly value={link.url} className="input min-h-[36px] flex-1 text-xs" onFocus={(e) => e.target.select()} />
            <button type="button" className={BUTTON} onClick={() => copy(link.url)}>
              <LuCopy className="h-3.5 w-3.5" /> {tr('Copy')}
            </button>
          </div>
        </div>
      )}

      {!info ? (
        <p className="animate-pulse text-xs text-muted">{tr('Loading…')}</p>
      ) : (
        <>
          <dl className="grid gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="font-semibold text-muted">{tr('Signed up from')}</dt>
              <dd className="mt-0.5 break-all text-ink">{info.signup.ip || '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">{tr('Device id')}</dt>
              <dd className="mt-0.5 break-all font-mono text-[11px] text-ink">{info.signup.device ? `${info.signup.device.slice(0, 10)}…` : '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted">{tr('Free trial')}</dt>
              <dd className="mt-0.5 text-ink">
                {TRIAL_LABEL[account.trialStatus] || '—'}
                {account.trialStatus === 'blocked' && account.trialReason && ` (${WHY[account.trialReason] || account.trialReason})`}
              </dd>
            </div>
          </dl>

          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
              <LuUsers className="h-3.5 w-3.5" /> {tr('Other accounts from the same device or network')} ({info.related.length})
            </p>
            {info.related.length === 0 ? (
              <p className="mt-1 text-xs text-muted">{tr('None found.')}</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {info.related.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
                    <span className="break-all text-ink">
                      {r.email} {r.disabled && <span className="text-red-600">({tr('Disabled')})</span>}
                    </span>
                    <span className="text-muted">
                      {r.why.map((w) => WHY[w] || w).join(', ')} · {TRIAL_LABEL[r.trialStatus] || (r.role === 'superadmin' ? tr('Super admin') : '—')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold text-muted">{tr('Sign ins')}</p>
            {info.events.length === 0 ? (
              <p className="mt-1 text-xs text-muted">{tr('None recorded yet.')}</p>
            ) : (
              <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto">
                {info.events.map((e, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
                    <span className={e.kind === 'login_failed' ? 'font-semibold text-red-600 dark:text-red-300' : 'text-ink'}>{EVENT_LABELS[e.kind] || e.kind}</span>
                    <span className="text-muted">
                      {deviceLabel(e.userAgent)} · {e.ip || '—'} · {when(e.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {info.actions.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted">{tr('What admins did')}</p>
              <ul className="mt-1.5 space-y-1">
                {info.actions.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
                    <span className="text-ink">{ACTION_LABELS[a.action] || a.action}{a.detail?.points ? ` · ${Number(a.detail.points).toLocaleString('en-IN')} ${tr('points')}` : ''}</span>
                    <span className="text-muted">{a.admin.email} · {when(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
