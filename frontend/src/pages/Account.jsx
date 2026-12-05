import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LuChevronDown } from 'react-icons/lu';
import api from '../lib/api.js';
import { setAccount, useAccount } from '../lib/account.js';
import AccountTypeChoice from '../components/AccountTypeChoice.jsx';
import ConfirmTypeChange from '../components/ConfirmTypeChange.jsx';
import BusinessForm from '../components/BusinessForm.jsx';
import ConfirmWord from '../components/ConfirmWord.jsx';
import GoogleButton from '../components/GoogleButton.jsx';
import TelegramCard, { telegramStateLabel, useTelegram } from '../components/TelegramCard.jsx';
import MetaCard, { META_RESULTS, metaStateLabel, useMeta } from '../components/MetaCard.jsx';
import WhatsAppCard from '../components/WhatsAppCard.jsx';
import WidgetCard, { useWidget, widgetStateLabel } from '../components/WidgetCard.jsx';
import SecurityCard from '../components/SecurityCard.jsx';
import { googleError, googleUrl } from '../lib/google.js';
import { tr } from '../lib/i18n.js';

function BusinessTeam() {
  const [members, setMembers] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('agent');
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/account/team').then(({ data }) => setMembers(data.members)), []);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const add = async (event) => {
    event.preventDefault(); setError('');
    try { await api.post('/account/team', { email, role }); setEmail(''); await load(); }
    catch (err) { setError(err.response?.data?.error || tr('Could not add team member.')); }
  };
  const remove = async (id) => { await api.delete(`/account/team/${id}`); await load(); };
  return <Card title={tr('Team access')} hint={tr('Add an existing Sheuli account to your business workspace.')}>
    <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr('Team member email')} className="input flex-1" />
      <select value={role} onChange={(e) => setRole(e.target.value)} className="input sm:w-36"><option value="admin">{tr('Admin')}</option><option value="agent">{tr('Agent')}</option><option value="viewer">{tr('Viewer')}</option></select>
      <button className="btn-primary px-5">{tr('Add member')}</button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-red-600">{tr(error)}</p>}
    <div className="mt-3 divide-y divide-line">{members.map((m) => <div key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="text-ink">{m.name || m.email} <span className="text-muted">· {tr(m.role)}</span></span><button type="button" onClick={() => remove(m.id)} className="text-xs text-red-600">{tr('Remove')}</button></div>)}</div>
  </Card>;
}

function Card({ id, title, hint, children }) {
  return (
    <section id={id} className="card scroll-mt-20 p-4 sm:p-6">
      <h2 className="section-title">{title}</h2>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// One channel: its status on a row, and its controls opening right below it,
// so connecting never sends you to another page.
function Integration({ id, name, good, status, open, onToggle, children }) {
  return (
    <div id={id} className="scroll-mt-20 py-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-xl px-1 text-left hover:bg-soft/60"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">{name}</span>
          <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
            <span className={`h-2 w-2 shrink-0 rounded-full ${good ? 'bg-emerald-500' : 'bg-line'}`} aria-hidden="true" />
            <span className="truncate">{status}</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-accent-strong">
          {open ? tr('Close') : good ? tr('Manage') : tr('Connect')}
          <LuChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {open && <div className="animate-rise px-1 pb-4 pt-2">{children}</div>}
    </div>
  );
}

export default function Account() {
  const { user } = useAccount();
  const [params] = useSearchParams();
  const [info, setInfo] = useState(null);
  const telegram = useTelegram();
  const meta = useMeta();
  const widget = useWidget();
  const [whatsapp, setWhatsapp] = useState('');
  const [password, setPassword] = useState('');
  const [nextType, setNextType] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [openPanel, setOpenPanel] = useState(() => params.get('open') || (params.get('google') === 'connected' ? 'calendar' : ''));
  const toggle = (name) => setOpenPanel((current) => (current === name ? '' : name));
  const [notice, setNotice] = useState(() => {
    if (params.get('error')) return { text: googleError(params.get('error')), error: true };
    if (params.get('google') === 'linked') return { text: tr('Google account connected.') };
    const metaResult = META_RESULTS[params.get('meta')];
    if (metaResult) return { ...metaResult, text: tr(metaResult.text) };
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

  const { calendar, gmail } = info;
  const linked = whatsapp === 'ready' || whatsapp === 'connected';

  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr('Account & connections')}</h1>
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
          onChange={(accountType) => accountType !== user.accountType && setNextType(accountType)}
        />
        {nextType && (
          <ConfirmTypeChange
            to={nextType}
            onClose={() => setNextType(null)}
            onConfirm={() => {
              setNextType(null);
              run(() => api.post('/account/type', { accountType: nextType }), tr('Saved'));
            }}
          />
        )}
      </Card>

      {user.accountType === 'business' && (
        <Card title={tr('Business profile')} hint={tr('Replies use this, including whether you are open right now.')}>
          <BusinessForm business={info.business} onSaved={() => { setNotice({ text: tr('Saved') }); load().catch(() => {}); }} />
          <button type="button" onClick={() => setRemoving(true)} className="mt-4 text-sm font-semibold text-red-700 hover:underline dark:text-red-300">{tr('Delete business')}</button>
          {removing && (
            <ConfirmWord
              title={tr('Delete this business?')}
              text={tr('Its profile, products, orders, invoices, business knowledge and business connections are erased for good. Your chats and personal settings stay, and the account becomes personal.')}
              word="delete"
              action={tr('Delete business')}
              onClose={() => setRemoving(false)}
              onConfirm={() => {
                setRemoving(false);
                run(() => api.post('/account/business/delete', { confirm: 'delete' }, { timeout: 60000 }), tr('The business was deleted.'));
              }}
            />
          )}
        </Card>
      )}
      {user.accountType === 'business' && <BusinessTeam />}

      <Card title={tr('Connections')} hint={tr('Tap a channel to connect it or change it here.')}>
        <div className="divide-y divide-line">
          <Integration id="whatsapp" name="WhatsApp" good={linked} status={linked ? tr('Connected') : tr('Not connected')} open={openPanel === 'whatsapp'} onToggle={() => toggle('whatsapp')}>
            <WhatsAppCard />
          </Integration>
          <Integration id="telegram" name="Telegram" good={telegram.info?.state === 'running'} status={telegram.failed ? tr('Not available right now') : telegramStateLabel(telegram.info)} open={openPanel === 'telegram'} onToggle={() => toggle('telegram')}>
            <p className="mb-3 text-sm text-muted">{tr('A second channel beside WhatsApp, with the same assistant, contacts, drafts, reminders and credit.')}</p>
            <TelegramCard telegram={telegram} onNotice={setNotice} />
          </Integration>
          {user.accountType === 'business' && (
            <Integration id="meta" name={tr('Facebook & Instagram')} good={meta.info?.pages.length > 0} status={metaStateLabel(meta)} open={openPanel === 'meta'} onToggle={() => toggle('meta')}>
              <MetaCard meta={meta} onNotice={setNotice} />
            </Integration>
          )}
          {user.accountType === 'business' && (
            <Integration id="gmail" name="Gmail" good={gmail?.connected} status={gmail?.connected ? gmail.email : tr('Not connected')} open={openPanel === 'gmail'} onToggle={() => toggle('gmail')}>
              {gmail?.connected ? (
                <div className="flex flex-wrap gap-2">
                  <Link to="/email" className="btn-primary px-5">{tr('Open email')}</Link>
                  <button type="button" onClick={() => window.confirm(tr('Disconnect Gmail?')) && run(() => api.delete('/account/gmail'), tr('Disconnected'))} className="btn-secondary px-4">{tr('Disconnect')}</button>
                </div>
              ) : gmail?.available ? (
                <>
                  <p className="mb-3 text-sm text-muted">{tr('Only email that arrives after you connect is looked at. Newsletters and no-reply senders are never answered.')}</p>
                  <GoogleButton href={googleUrl('gmail')} className="sm:!w-auto sm:px-6">{tr('Connect Gmail')}</GoogleButton>
                </>
              ) : (
                <p className="text-sm text-muted">{tr('Gmail is not set up on this server.')}</p>
              )}
            </Integration>
          )}
          <Integration
            id="calendar"
            name={tr('Google Calendar')}
            good={calendar.connected && !calendar.error}
            status={calendar.connected ? calendar.error || calendar.email : tr('Not connected')}
            open={openPanel === 'calendar'}
            onToggle={() => toggle('calendar')}
          >
            {calendar.connected ? (
              <div className="flex flex-wrap gap-2">
                <Link to="/calendar" className="btn-primary px-5">{tr('Open calendar')}</Link>
                <button
                  type="button"
                  onClick={() => window.confirm(tr('Disconnect Google Calendar?')) && run(() => api.delete('/account/calendar'), tr('Disconnected'))}
                  className="btn-secondary px-4"
                >
                  {tr('Disconnect')}
                </button>
              </div>
            ) : calendar.available ? (
              <>
                <p className="mb-3 text-sm text-muted">{tr('Connect it so replies know when you are busy. Without it, events you add stay in Sheuli.')}</p>
                <GoogleButton href={googleUrl('calendar')} className="sm:!w-auto sm:px-6">{tr('Connect Google Calendar')}</GoogleButton>
              </>
            ) : (
              <p className="text-sm text-muted">{tr('Google Calendar is not set up on this server.')}</p>
            )}
          </Integration>
          <Integration id="widget" name={tr('Website Widget')} good={widget.info?.connected} status={widgetStateLabel(widget)} open={openPanel === 'widget'} onToggle={() => toggle('widget')}>
            <WidgetCard widget={widget} onNotice={setNotice} />
          </Integration>
          <Integration name={tr('Google sign in')} good={Boolean(user.google)} status={user.google ? user.google.email : tr('Not connected')} open={openPanel === 'google'} onToggle={() => toggle('google')}>
            {user.google ? (
              <>
                {!user.hasPassword && <p className="mb-3 text-sm text-muted">{tr('Set a password below before you disconnect Google.')}</p>}
                <button type="button" disabled={!user.hasPassword} onClick={() => run(() => api.delete('/account/google'), tr('Disconnected'))} className="btn-secondary px-4 disabled:opacity-50">
                  {tr('Disconnect')}
                </button>
              </>
            ) : info.googleEnabled ? (
              <GoogleButton href={googleUrl('link')} className="sm:!w-auto sm:px-6">{tr('Connect Google')}</GoogleButton>
            ) : (
              <p className="text-sm text-muted">{tr('Google sign in is not set up on this server.')}</p>
            )}
          </Integration>
        </div>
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
            <input type="password" autoComplete="new-password" aria-label={tr('New password')} placeholder={tr('At least 8 characters')} value={password} onChange={(e) => setPassword(e.target.value)} className="input" />
            <button type="submit" disabled={password.length < 8} className="btn-primary px-6">{tr('Save')}</button>
          </form>
        </Card>
      )}

      <SecurityCard />
    </div>
  );
}
