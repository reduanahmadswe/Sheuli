import { useCallback, useEffect, useState } from 'react';
import { LuHistory } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { when } from './SecurityCard.jsx';

export const ACTION_LABELS = {
  credit_added: tr('Added points'),
  credit_removed: tr('Removed points'),
  role_changed: tr('Changed role'),
  account_disabled: tr('Disabled account'),
  account_enabled: tr('Enabled account'),
  account_deleted: tr('Deleted account'),
  bot_restarted: tr('Restarted bot'),
  trial_granted: tr('Gave free trial'),
  trial_blocked: tr('Stopped free trial'),
  email_verified: tr('Confirmed email'),
  logout_all: tr('Logged out everywhere'),
  reset_link: tr('Made a password reset link'),
  topup_approved: tr('Approved payment'),
  topup_rejected: tr('Rejected payment'),
  payment_method_added: tr('Added payment method'),
  payment_method_changed: tr('Changed payment method'),
  payment_method_deleted: tr('Deleted payment method'),
  payment_method_qr: tr('Uploaded payment QR'),
  payment_method_qr_removed: tr('Removed payment QR'),
  package_added: tr('Added package'),
  package_changed: tr('Changed package'),
  package_deleted: tr('Deleted package')
};

const FILTERS = [
  { value: '', label: tr('Everything') },
  { value: 'credit_added', label: tr('Added points') },
  { value: 'credit_removed', label: tr('Removed points') },
  { value: 'topup_approved', label: tr('Approved payment') },
  { value: 'topup_rejected', label: tr('Rejected payment') },
  { value: 'role_changed', label: tr('Changed role') },
  { value: 'trial_granted', label: tr('Gave free trial') },
  { value: 'account_deleted', label: tr('Deleted account') }
];

// The details worth a glance, in words.
function detailText(a) {
  const d = a.detail || {};
  const bits = [];
  if (d.points) bits.push(`${Number(d.points).toLocaleString('en-IN')} ${tr('points')}`);
  if (d.priceBdt) bits.push(`৳${Number(d.priceBdt).toLocaleString('en-IN')}`);
  if (d.trxId) bits.push(`TrxID ${d.trxId}`);
  if (d.from && d.to) bits.push(`${d.from} → ${d.to}`);
  else if (d.to) bits.push(`→ ${d.to}`);
  if (d.label) bits.push(d.label);
  if (d.number) bits.push(d.number);
  if (d.note) bits.push(`“${d.note}”`);
  return bits.join(' · ');
}

export default function AdminActivity({ flash }) {
  const [rows, setRows] = useState(null);
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);

  const load = useCallback(
    async (before = 0) => {
      try {
        const { data } = await api.get('/admin/actions', { params: { action, q, before, limit: 100 } });
        setRows((prev) => (before ? [...(prev || []), ...data.actions] : data.actions));
        setMore(data.actions.length === 100);
      } catch (err) {
        flash(tr(err.response?.data?.error || 'Could not load the log'), true);
      }
    },
    [action, q, flash]
  );

  useEffect(() => {
    const t = setTimeout(() => load(0), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title flex items-center gap-2">
        <LuHistory className="h-5 w-5 text-accent-strong" aria-hidden="true" />
        {tr('Activity log')}
      </h2>
      <p className="mt-1.5 text-sm text-muted">{tr('Every change made by a super admin: points, payments, roles, accounts. Nothing here can be edited or deleted.')}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <select value={action} onChange={(e) => setAction(e.target.value)} className="input sm:w-56">
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Search email, TrxID, note')} className="input sm:w-72" />
      </div>

      {!rows ? (
        <p className="mt-4 animate-pulse text-sm text-muted">{tr('Loading…')}</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">{tr('Nothing logged yet.')}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {rows.map((a) => (
            <li key={a.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  {ACTION_LABELS[a.action] || a.action}
                  {a.target?.email && <span className="font-normal text-muted"> · {a.target.email}</span>}
                </p>
                {detailText(a) && <p className="mt-0.5 break-words text-xs text-muted">{detailText(a)}</p>}
              </div>
              <p className="shrink-0 text-xs text-muted sm:text-right">
                {a.admin.email}
                <br />
                {when(a.createdAt)} · {a.ip}
              </p>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <button type="button" onClick={() => load(rows.at(-1).id)} className="btn-secondary mt-4 px-4">
          {tr('Show older')}
        </button>
      )}
    </section>
  );
}
