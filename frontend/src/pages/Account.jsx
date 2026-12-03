import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../lib/api.js';
import { setAccount, useAccount } from '../lib/account.js';
import AccountTypeChoice from '../components/AccountTypeChoice.jsx';
import BusinessForm from '../components/BusinessForm.jsx';
import GoogleButton from '../components/GoogleButton.jsx';
import TelegramCard, { telegramStateLabel, useTelegram } from '../components/TelegramCard.jsx';
import { googleError, googleUrl } from '../lib/google.js';
import { tr } from '../lib/i18n.js';

function Card({ id, title, hint, children }) {
  return (
    <section id={id} className="card scroll-mt-20 p-4 sm:p-6">
      <h2 className="section-title">{title}</h2>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Integration({ name, good, status, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{name}</p>
        <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
          <span className={`h-2 w-2 shrink-0 rounded-full ${good ? 'bg-emerald-500' : 'bg-line'}`} aria-hidden="true" />
          {status}
        </p>
      </div>
      {children}
    </div>
  );
}

export default function Account() {
  const { user } = useAccount();
  const [params] = useSearchParams();
  const [info, setInfo] = useState(null);
  const telegram = useTelegram();
  const [whatsapp, setWhatsapp] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState(() => {
    if (params.get('error')) return { text: googleError(params.get('error')), error: true };
    if (params.get('google') === 'linked') return { text: tr('Google account connected.') };
    return null;
  });

  const load = useCallback(async () => {
    const [{ data }, me] = await Promise.all([api.get('/account'), api.get('/auth/me')]);
    setInfo(data);
    if (me.data.authenticated) setAccount(me.data);
  }, []);

  useEffect(() => {
    load().catch(() => setNotice({ text: tr('Could not load your account.'), error: true }));
    api.get('/status').then(({ data }) => setWhatsapp(data.connection)).catch(() => {});
  }, [load]);

  const run = async (request, done) => {
    try {
      await request();
      await load();
      setNotice({ text: done });
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Could not save. Please try again.'), error: true });
    }
  };

  if (!info || !user) return <p className="animate-pulse text-muted">{notice?.text || tr('Loading…')}</p>;

  const { calendar } = info;
  const linked = whatsapp === 'ready' || whatsapp === 'connected';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="page-title">{tr('Account & integrations')}</h1>
      {notice && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
          {notice.text}
        </p>
      )}

      <Card title={tr('Account')} hint={user.email}>
        <div className="mb-4 flex items-center gap-3">
          {user.avatarUrl && <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full" />}
          <p className="text-sm font-semibold text-ink">{user.name || user.email}</p>
        </div>
        <AccountTypeChoice
          value={user.accountType}
          onChange={(accountType) => accountType !== user.accountType && run(() => api.post('/account/type', { accountType }), tr('Saved'))}
        />
      </Card>

      {user.accountType === 'business' && (
        <Card title={tr('Business profile')} hint={tr('Replies use this, including whether you are open right now.')}>
          <BusinessForm business={info.business} onSaved={() => setNotice({ text: tr('Saved') })} />
        </Card>
      )}

      <Card title={tr('Integrations')}>
        <div className="divide-y divide-line">
          <Integration name="WhatsApp" good={linked} status={linked ? tr('Connected') : tr('Not connected')}>
            <Link to="/settings" className="btn-secondary px-4">{tr('Manage')}</Link>
          </Integration>
          <Integration
            name={tr('Google Calendar')}
            good={calendar.connected && !calendar.error}
            status={calendar.connected ? calendar.error || calendar.email : tr('Not connected')}
          >
            <Link to="/calendar" className="btn-secondary px-4">{tr('Manage')}</Link>
          </Integration>
          <Integration name="Telegram" good={telegram.info?.state === 'running'} status={telegram.failed ? tr('Not available right now') : telegramStateLabel(telegram.info)}>
            <button type="button" onClick={() => document.getElementById('telegram')?.scrollIntoView({ behavior: 'smooth' })} className="btn-secondary px-4">
              {tr('Manage')}
            </button>
          </Integration>
          <Integration name={tr('Google sign in')} good={Boolean(user.google)} status={user.google ? user.google.email : tr('Not connected')}>
            {user.google ? (
              <button type="button" disabled={!user.hasPassword} onClick={() => run(() => api.delete('/account/google'), tr('Disconnected'))} className="btn-secondary px-4 disabled:opacity-50">
                {tr('Disconnect')}
              </button>
            ) : info.googleEnabled ? (
              <GoogleButton href={googleUrl('link')} className="!h-11 !w-auto px-4 !text-sm">{tr('Connect Google')}</GoogleButton>
            ) : null}
          </Integration>
        </div>
      </Card>

      <Card id="telegram" title={tr('Telegram bot')} hint={tr('A second channel beside WhatsApp, with the same assistant, contacts, drafts, reminders and credit.')}>
        <TelegramCard telegram={telegram} onNotice={setNotice} />
      </Card>

      {!user.hasPassword && (
        <Card title={tr('Set a password')} hint={tr('So you can also log in with your email, or disconnect Google.')}>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api.post('/account/password', { next: password }), tr('Password changed')).then(() => setPassword(''));
            }}
          >
            <input type="password" autoComplete="new-password" aria-label={tr('New password')} placeholder={tr('At least 6 characters')} value={password} onChange={(e) => setPassword(e.target.value)} className="input" />
            <button type="submit" disabled={password.length < 6} className="btn-primary px-6">{tr('Save')}</button>
          </form>
        </Card>
      )}
    </div>
  );
}
