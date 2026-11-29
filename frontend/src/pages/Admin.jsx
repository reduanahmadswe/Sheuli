import { LuCheck, LuTriangleAlert, LuRefreshCw, LuPlus, LuMinus } from 'react-icons/lu';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import api from '../lib/api.js';
import { useAccount, formatUsd } from '../lib/account.js';

const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

function Stat({ label, value }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-brand">{value}</p>
    </div>
  );
}

function botLabel(user) {
  if (user.disabled) return { text: 'Disabled', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' };
  if (user.bot?.error) return { text: 'Not started', cls: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300' };
  if (user.bot?.ready) return { text: 'Running', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' };
  if (user.bot?.running) return { text: 'Starting', cls: 'bg-accent/15 text-accent-strong' };
  return { text: 'Stopped', cls: 'bg-line text-muted' };
}

function CreditForm({ user, onDone, flash }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (sign) => {
    const value = Number(amount) * sign;
    if (!Number.isFinite(value) || value === 0) return flash('Enter an amount first', true);
    setBusy(true);
    try {
      await api.post(`/admin/users/${user.id}/credit`, { amount: value, note });
      flash(`${sign > 0 ? 'Added' : 'Removed'} ${formatUsd(Math.abs(value))} ${sign > 0 ? 'to' : 'from'} ${user.email}`);
      setAmount('');
      setNote('');
      onDone();
    } catch (err) {
      flash(err.response?.data?.error || 'Could not change credit', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <input
        type="number"
        min="0"
        step="0.5"
        value={amount}
        placeholder="Amount $"
        onChange={(e) => setAmount(e.target.value)}
        className={`${FIELD} sm:w-28`}
      />
      <input value={note} maxLength={200} placeholder="Note (e.g. paid bKash)" onChange={(e) => setNote(e.target.value)} className={`${FIELD} sm:w-48`} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => submit(1)}
          className="flex items-center gap-1 rounded-full bg-accent px-3 py-2 text-xs font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          <LuPlus className="h-3.5 w-3.5" /> Add
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => submit(-1)}
          className="flex items-center gap-1 rounded-full border border-line px-3 py-2 text-xs font-bold text-ink hover:border-red-500/50 disabled:opacity-50"
        >
          <LuMinus className="h-3.5 w-3.5" /> Remove
        </button>
      </div>
    </div>
  );
}

export default function Admin() {
  const { user: me } = useAccount();
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef(null);

  const flash = (text, error = false) => {
    clearTimeout(noticeTimer.current);
    setNotice({ text, error });
    noticeTimer.current = setTimeout(() => setNotice(null), 3000);
  };

  const load = useCallback(() => {
    api
      .get('/admin/users')
      .then(({ data: d }) => setData(d))
      .catch((err) => flash(err.response?.data?.error || 'Could not load users', true));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => {
      clearInterval(timer);
      clearTimeout(noticeTimer.current);
    };
  }, [load]);

  if (me && me.role !== 'superadmin') return <Navigate to="/" replace />;

  const toggleDisabled = async (user) => {
    try {
      await api.post(`/admin/users/${user.id}/disable`, { disabled: !user.disabled });
      flash(user.disabled ? 'Account enabled' : 'Account disabled');
      load();
    } catch (err) {
      flash(err.response?.data?.error || 'Could not update account', true);
    }
  };

  const restartBot = async (user) => {
    try {
      await api.post(`/admin/users/${user.id}/restart-bot`);
      flash('Bot restarting');
      load();
    } catch (err) {
      flash(err.response?.data?.error || 'Could not restart', true);
    }
  };

  const q = search.trim().toLowerCase();
  const users = (data?.users || []).filter(
    (u) => !q || u.email.toLowerCase().includes(q) || (u.name || '').toLowerCase().includes(q)
  );

  return (
    <div className="space-y-5">
      <div className="hero p-5 sm:p-7">
        <h1 className="page-title">Super admin</h1>
        <p className="mt-2 text-sm text-muted">
          All accounts, their credit and bots. New users get free credit on sign up; add more here when they pay.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-card md:bottom-8 ${
            notice.error ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {notice.error ? <LuTriangleAlert className="h-4 w-4" /> : <LuCheck className="h-4 w-4" />}
          {notice.text}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Users" value={data.totals.users} />
          <Stat label="Bots running" value={`${data.totals.bots} / ${data.totals.maxBots}`} />
          <Stat label="Credit given" value={formatUsd(data.totals.credit)} />
          <Stat label="Credit used" value={formatUsd(data.totals.used)} />
        </div>
      )}

      <section className="card p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="section-title">Accounts</h2>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email or name" className={`${FIELD} sm:w-64`} />
        </div>

        {!data && <p className="mt-4 animate-pulse text-sm text-muted">Loading…</p>}

        <div className="mt-4 divide-y divide-line">
          {users.map((u) => {
            const status = botLabel(u);
            return (
              <div key={u.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                      {u.name || 'No name'}
                      {u.role === 'superadmin' && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent-strong">Super admin</span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status.cls}`}>{status.text}</span>
                    </p>
                    <p className="break-all text-sm text-muted">{u.email}</p>
                    <p className="mt-1 text-xs text-muted">
                      Joined {u.createdAt?.slice(0, 10)} · Last login {u.lastLoginAt ? u.lastLoginAt.slice(0, 16) : 'never'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-xl font-extrabold ${u.balance <= 0 ? 'text-red-600 dark:text-red-300' : 'text-brand'}`}>
                      {formatUsd(u.balance)}
                    </p>
                    <p className="text-xs text-muted">
                      used {formatUsd(u.used)} of {formatUsd(u.credit)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <CreditForm user={u} onDone={load} flash={flash} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => restartBot(u)}
                      disabled={u.disabled}
                      className="flex items-center gap-1 rounded-full border border-line px-3 py-2 text-xs font-bold text-ink hover:border-accent/50 disabled:opacity-50"
                    >
                      <LuRefreshCw className="h-3.5 w-3.5" /> Restart bot
                    </button>
                    {u.id !== me?.id && (
                      <button
                        type="button"
                        onClick={() => toggleDisabled(u)}
                        className={`rounded-full px-3 py-2 text-xs font-bold ${
                          u.disabled ? 'bg-emerald-600 text-white' : 'border border-red-500/40 text-red-600 dark:text-red-300'
                        }`}
                      >
                        {u.disabled ? 'Enable' : 'Disable'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {data && users.length === 0 && <p className="py-4 text-sm text-muted">No accounts found.</p>}
        </div>
      </section>
    </div>
  );
}
