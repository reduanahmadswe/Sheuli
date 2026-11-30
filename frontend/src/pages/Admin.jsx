import { LuCheck, LuTriangleAlert, LuRefreshCw, LuPlus, LuMinus, LuShield, LuUserRound } from 'react-icons/lu';
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../lib/api.js';
import { useAccount, formatUsd, isSuperAdmin } from '../lib/account.js';
import { tr } from '../lib/i18n.js';

const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink outline-none ring-accent/50 focus:ring-2';
const BUTTON =
  'flex items-center gap-1 rounded-full border border-line px-3 py-2 text-xs font-bold text-ink hover:border-accent/50 disabled:opacity-50';

function Stat({ label, value }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-brand">{value}</p>
    </div>
  );
}

function Badge({ text, cls }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${cls}`}>{text}</span>;
}

function botLabel(user) {
  if (user.disabled) return { text: tr('Disabled'), cls: 'bg-red-500/15 text-red-700 dark:text-red-300' };
  if (user.bot?.error) return { text: tr('Not started'), cls: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300' };
  if (user.bot?.ready) return { text: tr('Bot running'), cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' };
  if (user.bot?.running) return { text: tr('Bot starting'), cls: 'bg-accent/15 text-accent-strong' };
  return { text: tr('Bot stopped'), cls: 'bg-line text-muted' };
}

// Changing a role takes a second click, because it stops or grants real access.
function RoleButton({ user, onConfirm }) {
  const [asking, setAsking] = useState(false);
  const toAdmin = !isSuperAdmin(user);
  const Icon = toAdmin ? LuShield : LuUserRound;

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={BUTTON}>
        <Icon className="h-3.5 w-3.5" /> {toAdmin ? tr('Make super admin') : tr('Make user')}
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-ink">
        {toAdmin
          ? tr('{email} will manage all accounts. Their WhatsApp assistant stops.', { email: user.email })
          : tr('{email} will lose admin access and get a normal user dashboard.', { email: user.email })}
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={() => {
            setAsking(false);
            onConfirm(user, toAdmin ? 'superadmin' : 'user');
          }}
          className="rounded-full bg-accent px-3 py-2 text-xs font-bold text-white hover:bg-accent-hover"
        >
          {tr('Confirm')}
        </button>
        <button type="button" onClick={() => setAsking(false)} className={BUTTON}>
          {tr('Cancel')}
        </button>
      </div>
    </div>
  );
}

function CreditForm({ user, onDone, flash }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (sign) => {
    const value = Number(amount) * sign;
    if (!Number.isFinite(value) || value === 0) return flash(tr('Enter an amount first'), true);
    setBusy(true);
    try {
      await api.post(`/admin/users/${user.id}/credit`, { amount: value, note });
      flash(`${sign > 0 ? tr('Added') : tr('Removed')} ${formatUsd(Math.abs(value))} ${sign > 0 ? 'to' : 'from'} ${user.email}`);
      setAmount('');
      setNote('');
      onDone();
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not change credit'), true);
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
        placeholder={tr('Amount $')}
        onChange={(e) => setAmount(e.target.value)}
        className={`${FIELD} sm:w-28`}
      />
      <input value={note} maxLength={200} placeholder={tr('Note (e.g. paid bKash)')} onChange={(e) => setNote(e.target.value)} className={`${FIELD} sm:w-48`} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => submit(1)}
          className="flex items-center gap-1 rounded-full bg-accent px-3 py-2 text-xs font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          <LuPlus className="h-3.5 w-3.5" />{' '}{tr('Add')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => submit(-1)}
          className="flex items-center gap-1 rounded-full border border-line px-3 py-2 text-xs font-bold text-ink hover:border-red-500/50 disabled:opacity-50"
        >
          <LuMinus className="h-3.5 w-3.5" />{' '}{tr('Remove')}
        </button>
      </div>
    </div>
  );
}

function AccountRow({ account, isMe, actions, flash, reload }) {
  const admin = isSuperAdmin(account);
  const status = admin
    ? account.disabled
      ? { text: tr('Disabled'), cls: 'bg-red-500/15 text-red-700 dark:text-red-300' }
      : null
    : botLabel(account);
  // Your own account and the .env super admin cannot be changed from here.
  const locked = isMe || account.protected;

  return (
    <div className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
            {account.name || tr('No name')}
            {isMe && <Badge text={tr('You')} cls="bg-accent/15 text-accent-strong" />}
            {account.protected && <Badge text={tr('Set in .env')} cls="bg-line text-muted" />}
            {status && <Badge text={status.text} cls={status.cls} />}
          </p>
          <p className="break-all text-sm text-muted">{account.email}</p>
          <p className="mt-1 text-xs text-muted">
            {tr('Joined')}{' '}{account.createdAt?.slice(0, 10)}{' '}{tr('· Last login')}{' '}{account.lastLoginAt ? account.lastLoginAt.slice(0, 16) : 'never'}
          </p>
        </div>
        {!admin && (
          <div className="sm:text-right">
            <p className={`text-xl font-extrabold ${account.balance <= 0 ? 'text-red-600 dark:text-red-300' : 'text-brand'}`}>
              {formatUsd(account.balance)}
            </p>
            <p className="text-xs text-muted">
              {tr('used')}{' '}{formatUsd(account.used)}{' '}{tr('of')}{' '}{formatUsd(account.credit)}
            </p>
          </div>
        )}
      </div>

      {!admin && <CreditForm user={account} onDone={reload} flash={flash} />}

      <div className="flex flex-wrap gap-2">
        {!admin && (
          <button type="button" onClick={() => actions.restartBot(account)} disabled={account.disabled} className={BUTTON}>
            <LuRefreshCw className="h-3.5 w-3.5" />{' '}{tr('Restart bot')}
          </button>
        )}
        {!locked && (
          <button
            type="button"
            onClick={() => actions.toggleDisabled(account)}
            className={`rounded-full px-3 py-2 text-xs font-bold ${
              account.disabled ? 'bg-emerald-600 text-white' : 'border border-red-500/40 text-red-600 dark:text-red-300'
            }`}
          >
            {account.disabled ? tr('Enable') : tr('Disable')}
          </button>
        )}
        {!locked && <RoleButton user={account} onConfirm={actions.changeRole} />}
      </div>
    </div>
  );
}

function PasswordCard({ flash }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.post('/account/password', { current, next });
      setCurrent('');
      setNext('');
      flash(tr('Password changed'));
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not change password'), true);
    }
  };

  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title">{tr('My password')}</h2>
      <form onSubmit={submit} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">{tr('Current password')}</span>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={FIELD} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">{tr('New password')}</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={FIELD} />
        </label>
        <button
          type="submit"
          disabled={!current || next.length < 6}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {tr('Change password')}
        </button>
      </form>
    </section>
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
      .catch((err) => flash(tr(err.response?.data?.error || 'Could not load users'), true));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => {
      clearInterval(timer);
      clearTimeout(noticeTimer.current);
    };
  }, [load]);

  const run = async (request, success, failure) => {
    try {
      await request();
      flash(success);
      load();
    } catch (err) {
      flash(tr(err.response?.data?.error || failure), true);
    }
  };

  const actions = {
    toggleDisabled: (user) =>
      run(
        () => api.post(`/admin/users/${user.id}/disable`, { disabled: !user.disabled }),
        user.disabled ? tr('Account enabled') : tr('Account disabled'),
        tr('Could not update account')
      ),
    restartBot: (user) => run(() => api.post(`/admin/users/${user.id}/restart-bot`), tr('Bot restarting'), tr('Could not restart')),
    changeRole: (user, role) =>
      run(
        () => api.post(`/admin/users/${user.id}/role`, { role }),
        role === 'superadmin' ? tr('{email} is now a super admin', { email: user.email }) : tr('{email} is now a user', { email: user.email }),
        tr('Could not change role')
      )
  };

  const q = search.trim().toLowerCase();
  const matches = (data?.users || []).filter(
    (u) => !q || u.email.toLowerCase().includes(q) || (u.name || '').toLowerCase().includes(q)
  );
  const sections = [
    { title: tr('Users'), empty: tr('No users found.'), list: matches.filter((u) => !isSuperAdmin(u)) },
    { title: tr('Super admins'), empty: tr('No super admins found.'), list: matches.filter(isSuperAdmin) }
  ];

  return (
    <div className="space-y-5">
      <div className="hero p-5 sm:p-7">
        <h1 className="page-title">{tr('Super admin')}</h1>
        <p className="mt-2 text-sm text-muted">
          {tr('Manage accounts, credit and roles. Super admins have no WhatsApp assistant of their own.')}
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`fixed bottom-8 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-card ${
            notice.error ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {notice.error ? <LuTriangleAlert className="h-4 w-4" /> : <LuCheck className="h-4 w-4" />}
          {notice.text}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={tr('Users')} value={data.totals.users} />
          <Stat label={tr('Bots running')} value={`${data.totals.bots} / ${data.totals.maxBots}`} />
          <Stat label={tr('Credit given')} value={formatUsd(data.totals.credit)} />
          <Stat label={tr('Credit used')} value={formatUsd(data.totals.used)} />
        </div>
      )}

      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search email or name')} className={`${FIELD} sm:w-72`} />

      {!data && <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>}

      {data &&
        sections.map((section) => (
          <section key={section.title} className="card p-4 sm:p-6">
            <h2 className="section-title">
              {section.title} ({section.list.length})
            </h2>
            <div className="mt-4 divide-y divide-line">
              {section.list.map((u) => (
                <AccountRow key={`${u.id}-${u.role}`} account={u} isMe={u.id === me?.id} actions={actions} flash={flash} reload={load} />
              ))}
              {section.list.length === 0 && <p className="py-4 text-sm text-muted">{section.empty}</p>}
            </div>
          </section>
        ))}

      <PasswordCard flash={flash} />
    </div>
  );
}
