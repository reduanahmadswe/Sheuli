// Connecting the user's own Telegram bot and running it. The BotFather token is
// sent once and never comes back from the server.
import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { tr } from '../lib/i18n.js';

export function telegramStateLabel(info, { withName = true } = {}) {
  if (!info) return tr('Loading…');
  const named = (label) => (withName ? `${label} · @${info.bot.username}` : label);
  if (info.state === 'running') return named(tr('Running'));
  if (info.state === 'stopped') return named(tr('Stopped'));
  if (info.state === 'error') return tr(info.error || 'Not running');
  return tr('Not connected');
}

// Loads the bot's status and follows changes made elsewhere (for example the
// owner pressing Start in Telegram).
export function useTelegram() {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    () =>
      api
        .get('/telegram')
        .then(({ data }) => {
          setInfo(data);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    []
  );

  useEffect(() => {
    load();
    const socket = getSocket();
    socket.on('telegram:status', setInfo);
    return () => socket.off('telegram:status', setInfo);
  }, [load]);

  return { info, setInfo, failed, load };
}

function Check({ checked, onChange, label, hint }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-current" />
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

function Options({ options, onSave, busy }) {
  const [welcomeEnabled, setWelcomeEnabled] = useState(options.welcomeEnabled);
  const [welcome, setWelcome] = useState(options.welcome);
  const [whitelistOnly, setWhitelistOnly] = useState(options.whitelistOnly);

  return (
    <form
      className="space-y-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ welcomeEnabled, welcome, whitelistOnly });
      }}
    >
      <Check
        checked={welcomeEnabled}
        onChange={setWelcomeEnabled}
        label={tr('Welcome message')}
        hint={tr('Sent when someone presses Start, even while auto-reply is off. It costs nothing.')}
      />
      {welcomeEnabled && (
        <textarea
          value={welcome}
          maxLength={1000}
          rows={3}
          aria-label={tr('Welcome message')}
          placeholder={options.defaultWelcome}
          onChange={(e) => setWelcome(e.target.value)}
          className="input resize-none"
        />
      )}
      <Check
        checked={whitelistOnly}
        onChange={setWhitelistOnly}
        label={tr('Reply only to people I allow')}
        hint={tr('Anyone can find a bot. With this on, only contacts you mark “Allowed” on the Contacts page get replies.')}
      />
      <button type="submit" disabled={busy} className="btn-secondary px-6">{tr('Save')}</button>
    </form>
  );
}

function OwnerChat({ info, link, busy, onLink, onUnlink }) {
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-sm font-semibold text-ink">{tr('Your own Telegram chat')}</p>
      <p className="text-xs text-muted">
        {tr('Link your account to give commands such as /on, /off and /calendar to the bot, and to get reminders, summaries and urgent alerts there.')}
      </p>
      {info.owner ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink">{tr('Linked to {name}', { name: info.owner.name || 'Telegram' })}</p>
          <button type="button" disabled={busy} onClick={onUnlink} className="btn-secondary px-4">{tr('Unlink')}</button>
        </div>
      ) : (
        <>
          <button type="button" disabled={busy || info.state !== 'running'} onClick={onLink} className="btn-secondary px-4">
            {tr('Link my Telegram')}
          </button>
          {link && info.linkPending && (
            <div className="rounded-xl border border-accent/50 bg-saffron/10 p-3 text-sm text-ink">
              <a href={link.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-strong underline">
                {tr('Open Telegram and press Start')}
              </a>
              <p className="mt-1 text-xs text-muted">{tr('Or send this to your bot. It works once, for 10 minutes.')}</p>
              <code className="mt-1 block break-all text-xs">{link.command}</code>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function TelegramCard({ telegram, onNotice }) {
  const { info, setInfo, failed, load } = telegram;
  const [token, setToken] = useState('');
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (request, done) => {
    setBusy(true);
    try {
      const { data } = await request();
      if (data?.state) setInfo(data);
      if (done) onNotice({ text: typeof done === 'function' ? done(data) : done });
      return data;
    } catch (err) {
      onNotice({ text: tr(err.response?.data?.error || 'Could not save. Please try again.'), error: true });
      load();
      return null;
    } finally {
      setBusy(false);
    }
  };

  const works = (data) => tr('The token works: @{bot}', { bot: data.bot.username });

  if (!info) {
    return failed ? (
      <button type="button" onClick={load} className="btn-secondary px-4">{tr('Try again')}</button>
    ) : (
      <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>
    );
  }

  if (!info.connected) {
    return (
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.post('/telegram/connect', { token }), tr('Telegram connected'))) setToken('');
        }}
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>
            {tr('In Telegram, open')}{' '}
            <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-strong underline">@BotFather</a>{' '}
            {tr('and send /newbot.')}
          </li>
          <li>{tr('Copy the token it gives you and paste it here.')}</li>
        </ol>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          aria-label={tr('Bot token')}
          placeholder={tr('Bot token')}
          className="input"
        />
        <p className="text-xs text-muted">{tr('The token is stored encrypted and is never shown again. Any webhook set on this bot is removed.')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !token.trim()} className="btn-primary px-6">{tr('Connect')}</button>
          <button type="button" disabled={busy || !token.trim()} onClick={() => run(() => api.post('/telegram/verify', { token }), works)} className="btn-secondary px-4">
            {tr('Check token')}
          </button>
        </div>
      </form>
    );
  }

  const running = info.state === 'running';
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold text-ink">
          {info.bot.name}{' '}
          <a href={`https://t.me/${info.bot.username}`} target="_blank" rel="noopener noreferrer" className="text-accent-strong underline">@{info.bot.username}</a>
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-xs text-muted" role="status">
          <span className={`h-2 w-2 shrink-0 rounded-full ${running ? 'bg-emerald-500' : info.state === 'error' ? 'bg-red-500' : 'bg-line'}`} aria-hidden="true" />
          {telegramStateLabel(info, { withName: false })}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {info.state === 'stopped' || info.state === 'error' ? (
          <button type="button" disabled={busy} onClick={() => run(() => api.post('/telegram/start'), tr('Telegram bot started'))} className="btn-primary px-6">{tr('Start')}</button>
        ) : null}
        {info.state !== 'stopped' && (
          <button type="button" disabled={busy} onClick={() => run(() => api.post('/telegram/stop'), tr('Telegram bot stopped'))} className="btn-secondary px-4">{tr('Stop')}</button>
        )}
        <button type="button" disabled={busy} onClick={() => run(() => api.post('/telegram/verify'), works)} className="btn-secondary px-4">{tr('Check connection')}</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => window.confirm(tr('Disconnect the Telegram bot? Its chats stay in your history.')) && run(() => api.delete('/telegram'), tr('Disconnected'))}
          className="btn-secondary px-4 text-red-700 dark:text-red-300"
        >
          {tr('Disconnect')}
        </button>
      </div>
      <OwnerChat
        info={info}
        link={link}
        busy={busy}
        onLink={async () => {
          const data = await run(() => api.post('/telegram/owner-link'));
          if (data) {
            setLink(data);
            load();
          }
        }}
        onUnlink={() => run(() => api.delete('/telegram/owner'), tr('Disconnected'))}
      />
      <Options options={info.options} busy={busy} onSave={(options) => run(() => api.put('/telegram/options', options), tr('Saved'))} />
    </div>
  );
}
