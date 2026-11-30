import { LuSlidersHorizontal, LuMessageSquare, LuSunrise, LuSmartphone, LuCheck, LuLock, LuTriangleAlert } from 'react-icons/lu';
import PhoneApp from '../components/PhoneApp.jsx';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { useAssistantName } from '../lib/identity.js';
import { tr, dateLocale } from '../lib/i18n.js';

// Every change on this page saves by itself; a small "Saved" note confirms it.

const TABS = [
  { id: 'general', label: tr('General'), icon: LuSlidersHorizontal },
  { id: 'replies', label: tr('Replies'), icon: LuMessageSquare },
  { id: 'summary', label: tr('Summary'), icon: LuSunrise },
  { id: 'account', label: tr('Account'), icon: LuSmartphone }
];

const MODEL_OPTIONS = [
  { value: 'gpt-4o-mini', label: tr('gpt-4o-mini (cheapest, recommended)') },
  { value: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
  { value: 'gpt-4o', label: tr('gpt-4o (smarter, costs more)') }
];
const VOICE_OPTIONS = [
  { value: 'nova', label: tr('Nova (warm female)') },
  { value: 'shimmer', label: tr('Shimmer (clear female)') },
  { value: 'alloy', label: tr('Alloy (neutral)') },
  { value: 'echo', label: tr('Echo (calm male)') },
  { value: 'fable', label: tr('Fable (expressive)') },
  { value: 'onyx', label: tr('Onyx (deep male)') }
];
const RATE_LIMITS = [5, 10, 20, 50, 100, 0];
const OWNER_PAUSES = [10, 30, 60, 180, 0];
const COST_LIMITS = [0.25, 0.5, 1, 2, 5];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const STATUS_LABEL = {
  initializing: { text: tr('Starting up…'), color: 'bg-yellow-400' },
  qr: { text: tr('Waiting for QR scan'), color: 'bg-yellow-400' },
  authenticated: { text: tr('Signed in — starting up…'), color: 'bg-blue-400' },
  loading: { text: tr('Loading chats…'), color: 'bg-blue-400' },
  ready: { text: tr('Connected'), color: 'bg-emerald-400' },
  connected: { text: tr('Connected'), color: 'bg-emerald-400' },
  disconnected: { text: tr('Disconnected — reconnecting'), color: 'bg-red-400' },
  auth_failure: { text: tr('Sign-in failed'), color: 'bg-red-400' },
  logging_out: { text: tr('Logging out…'), color: 'bg-yellow-400' },
  needs_qr: { text: tr('Preparing a new QR code…'), color: 'bg-yellow-400' }
};

function getStatusDisplay(status, percent, switchingAccount, sessionRecoveryFailed) {
  if (switchingAccount && status !== 'qr') return { text: tr('Switching account…'), color: 'bg-yellow-400' };
  if (status === 'qr' && sessionRecoveryFailed) {
    return { text: tr('Couldn\'t restore the session — scan the QR code below.'), color: 'bg-red-400' };
  }
  if (status === 'loading') return { text: tr('Loading chats… {percent}%', { percent: percent || 0 }), color: 'bg-blue-400' };
  return STATUS_LABEL[status] || STATUS_LABEL.initializing;
}

function formatDiagnosticTime(iso) {
  if (!iso) return tr('never');
  return new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`).toLocaleString(dateLocale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2.5 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

function Card({ title, hint, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title">{title}</h2>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-2 divide-y divide-line">{children}</div>
    </section>
  );
}

// One setting: what it is on the left, the control on the right (below on phones).
function Row({ label, hint, children }) {
  return (
    <div className="flex flex-col gap-2 py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="w-full shrink-0 sm:w-64">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      onClick={onChange}
      aria-pressed={checked}
      aria-label={label}
      className={`relative h-7 w-12 rounded-full transition-colors sm:ml-auto sm:block ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span
        className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function Choice({ selected, onClick, title, text }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-2xl border p-4 text-left transition ${
        selected ? 'border-accent bg-accent/10' : 'border-line bg-card hover:border-accent/50'
      }`}
    >
      <span className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
        {title}
        {selected && <LuCheck className="shrink-0 text-accent" aria-hidden="true" />}
      </span>
      <span className="mt-1 block text-xs text-muted">{text}</span>
    </button>
  );
}

// Saves when the field is left (or Enter is pressed), and only if it changed.
function NameField({ value, placeholder, onSave }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <input
      value={draft}
      maxLength={40}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={FIELD}
    />
  );
}

function InfoRow({ label, value, good }) {
  const tone = good === undefined ? 'text-ink' : good ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300';
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-muted">{label}</span>
      <span className={`min-w-0 break-all text-right font-medium ${tone}`}>{value}</span>
    </div>
  );
}

export default function Settings() {
  const assistant = useAssistantName();
  const navigate = useNavigate();

  const [tab, setTab] = useState('general');
  const [settings, setSettings] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef(null);

  const [diagnostics, setDiagnostics] = useState(null);
  const [waStatus, setWaStatus] = useState('initializing');
  const [loadingPercent, setLoadingPercent] = useState(0);
  const [waInfo, setWaInfo] = useState(null);
  const [waQr, setWaQr] = useState(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [sessionRecoveryFailed, setSessionRecoveryFailed] = useState(false);
  const [pairingRejectedHint, setPairingRejectedHint] = useState(false);

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [clearHistoryCheckbox, setClearHistoryCheckbox] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  // QR is only meaningful while waiting for a scan.
  const applyConnection = (status, details = {}) => {
    setWaStatus(status);
    if (details.loadingPercent !== undefined) setLoadingPercent(details.loadingPercent);
    setSwitchingAccount(Boolean(details.switchingAccount));
    setSessionRecoveryFailed(Boolean(details.sessionRecoveryFailed));
    setPairingRejectedHint(Boolean(details.pairingRejectedHint));
    if (['authenticated', 'loading', 'ready', 'connected', 'logging_out'].includes(status)) setWaQr(null);
  };

  const loadDiagnostics = async () => {
    try {
      const { data } = await api.get('/diagnostics');
      setDiagnostics(data);
      if (data.whatsapp) {
        applyConnection(data.whatsapp.state, data.whatsapp);
        if (data.whatsapp.number || data.whatsapp.name) {
          setWaInfo({ number: data.whatsapp.number, name: data.whatsapp.name });
        }
      }
    } catch {
      // Keep the last known values on screen.
    }
  };

  useEffect(() => {
    api.get('/settings').then(({ data }) => setSettings(data));
    api.get('/settings/schedule').then(({ data }) => setSchedule(data));
    api.get('/status').then(({ data }) => {
      applyConnection(data.connection, data);
      setWaInfo(data.info);
      if (data.qr) setWaQr(data.qr);
    });
    loadDiagnostics();
    const interval = setInterval(loadDiagnostics, 10000);

    const socket = getSocket();
    const onWaStatus = (details) => {
      if (typeof details === 'string') return applyConnection(details);
      applyConnection(details?.status || details?.connection || 'initializing', details);
      if (details?.info !== undefined) setWaInfo(details.info);
    };
    const onWaQr = ({ qr }) => setWaQr(qr);
    socket.on('whatsapp:status', onWaStatus);
    socket.on('whatsapp:qr', onWaQr);

    return () => {
      clearInterval(interval);
      clearTimeout(noticeTimer.current);
      socket.off('whatsapp:status', onWaStatus);
      socket.off('whatsapp:qr', onWaQr);
    };
  }, []);

  const flash = (text, error = false) => {
    clearTimeout(noticeTimer.current);
    setNotice({ text, error });
    noticeTimer.current = setTimeout(() => setNotice(null), error ? 5000 : 2000);
  };

  // Sends only what changed.
  const save = async (changes) => {
    try {
      const { data } = await api.put('/settings', changes);
      setSettings(data);
      flash('Saved');
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save. Please try again.'), true);
    }
  };

  const saveSchedule = async (changes) => {
    const next = { ...schedule, ...changes };
    setSchedule(next);
    if (next.scheduleStart === next.scheduleEnd) {
      flash(tr('Start and end time cannot be the same.'), true);
      return;
    }
    try {
      const { data } = await api.put('/settings/schedule', {
        mode: next.mode,
        scheduleStart: next.scheduleStart,
        scheduleEnd: next.scheduleEnd,
        scheduleDays: next.scheduleDays
      });
      setSchedule(data);
      flash('Saved');
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save the timetable.'), true);
    }
  };

  const toggleDay = (day) => {
    const current = schedule.scheduleDays || [];
    saveSchedule({ scheduleDays: current.includes(day) ? current.filter((d) => d !== day) : [...current, day] });
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    setLogoutError('');
    try {
      await api.post('/whatsapp/logout', { clearHistory: clearHistoryCheckbox });
      setShowLogoutModal(false);
      setClearHistoryCheckbox(false);
      navigate('/');
    } catch (err) {
      setLogoutError(tr(err.response?.data?.error || 'Failed to log out WhatsApp account.'));
    } finally {
      setLoggingOut(false);
    }
  };

  if (!settings || !schedule) {
    return <p className="text-muted">{tr('Loading settings…')}</p>;
  }

  const status = getStatusDisplay(waStatus, loadingPercent, switchingAccount, sessionRecoveryFailed);
  const connected = waStatus === 'ready' || waStatus === 'connected';
  const voiceMode = settings.voiceReplyMode || 'auto';
  // Keep a previously chosen value selectable even if it isn't one of the presets.
  const rateLimits = RATE_LIMITS.includes(settings.rateLimitPerHour) ? RATE_LIMITS : [settings.rateLimitPerHour, ...RATE_LIMITS];
  const costLimits = COST_LIMITS.includes(Number(settings.costLimitDaily))
    ? COST_LIMITS
    : [Number(settings.costLimitDaily), ...COST_LIMITS];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="page-title">{tr('Settings')}</h1>
        <p className="text-sm text-muted">{tr('Changes are saved automatically.')}</p>
      </div>

      <div role="tablist" className="card grid grid-cols-4 gap-1 p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-semibold transition sm:flex-row sm:justify-center sm:gap-2 sm:text-sm ${
              tab === item.id ? 'bg-accent text-white' : 'text-muted hover:bg-soft hover:text-ink'
            }`}
          >
            <item.icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <>
          <Card title={tr('Names')}>
            <Row label={tr('Assistant name')} hint={tr('What your assistant calls itself.')}>
              <NameField value={settings.assistantName} placeholder="AI HELPER" onSave={(v) => save({ assistantName: v })} />
            </Row>
            <Row label={tr('Your name')} hint={tr('Empty means your WhatsApp account name.')}>
              <NameField value={settings.ownerName} placeholder={settings.effectiveOwnerName} onSave={(v) => save({ ownerName: v })} />
            </Row>
          </Card>

          <Card title={tr('Phone app & notifications')}>
            <div className="pt-3">
              <PhoneApp />
            </div>
          </Card>

          <Card title={tr('When should it reply?')}>
            <div className="grid gap-3 pt-3 sm:grid-cols-2">
              <Choice
                selected={schedule.mode === 'manual'}
                onClick={() => saveSchedule({ mode: 'manual' })}
                title={tr('I\'ll switch it myself')}
                text={tr('Use the switch on Overview, or send /on and /off to yourself.')}
              />
              <Choice
                selected={schedule.mode === 'schedule'}
                onClick={() => saveSchedule({ mode: 'schedule' })}
                title={tr('On a timetable')}
                text={tr('Replies only during the hours you pick.')}
              />
            </div>

            {schedule.mode === 'schedule' && (
              <div className="mt-4 flex flex-col gap-4 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['scheduleStart', 'From'],
                    ['scheduleEnd', 'Until']
                  ].map(([key, label]) => (
                    <label key={key} className="text-sm font-semibold text-ink">
                      {label}
                      <input
                        type="time"
                        value={schedule[key]}
                        onChange={(e) => setSchedule({ ...schedule, [key]: e.target.value })}
                        onBlur={() => saveSchedule({})}
                        className={`${FIELD} mt-1`}
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const on = (schedule.scheduleDays || []).includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        aria-pressed={on}
                        className={`rounded-lg border py-2 text-xs font-semibold ${
                          on ? 'border-accent bg-accent/10 text-accent-strong' : 'border-line text-muted'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted">
                  {tr('Times are in {timezone}.', { timezone: schedule.timezone })}
                  {schedule.scheduleStart > schedule.scheduleEnd && tr(' This window runs overnight.')}
                </p>
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'replies' && (
        <>
          <Card title={tr('Voice notes')}>
            <Row label={tr('Reply with')} hint={tr('How to answer incoming messages.')}>
              <select value={voiceMode} onChange={(e) => save({ voiceReplyMode: e.target.value })} className={FIELD}>
                <option value="auto">{tr('Same as they sent')}</option>
                <option value="text">{tr('Always text')}</option>
                <option value="voice">{tr('Always voice')}</option>
              </select>
            </Row>
            {voiceMode !== 'text' && (
              <Row label={tr('Voice')}>
                <select value={settings.ttsVoice || 'nova'} onChange={(e) => save({ ttsVoice: e.target.value })} className={FIELD}>
                  {VOICE_OPTIONS.map((voice) => (
                    <option key={voice.value} value={voice.value}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              </Row>
            )}
          </Card>

          <Card title={tr('Control')}>
            <Row label={tr('Approve replies first')} hint={tr('Replies are written but wait under Live Messages until you send them.')}>
              <Toggle
                checked={Boolean(settings.draftMode)}
                onChange={() => save({ draftMode: !settings.draftMode })}
                label={tr('Approve replies before sending')}
              />
            </Row>
            <Row
              label={tr('Make reminders')}
              hint={tr('When someone writes “kal 5 tay call dio”, remind you in your own chat at that time.')}
            >
              <Toggle
                checked={Boolean(settings.remindersEnabled)}
                onChange={() => save({ remindersEnabled: !settings.remindersEnabled })}
                label={tr('Make reminders from messages')}
              />
            </Row>
          </Card>

          <Card title={tr('Reply style')}>
            <Row
              label={tr('Emoji in replies')}
              hint={tr('Understands the mood of each message and adds 1–2 fitting emoji (😊 🙏 😂 🤲). Turn off for plain text.')}
            >
              <Toggle
                checked={settings.emojiEnabled !== false}
                onChange={() => save({ emojiEnabled: settings.emojiEnabled === false })}
                label={tr('Emoji in replies')}
              />
            </Row>
            <Row
              label={tr('Don’t answer “ok” and “bye”')}
              hint={tr('A message that only closes the chat gets a reaction (👍 ❤️) instead of a reply.')}
            >
              <Toggle
                checked={settings.quietEndings !== false}
                onChange={() => save({ quietEndings: settings.quietEndings === false })}
                label={tr('React instead of replying to closing messages')}
              />
            </Row>
            <Row
              label={tr('Remember things about contacts')}
              hint={tr('Notes useful facts from chats, which you can read and delete under Contacts. Uses a little extra credit.')}
            >
              <Toggle
                checked={Boolean(settings.memoryEnabled)}
                onChange={() => save({ memoryEnabled: !settings.memoryEnabled })}
                label={tr('Remember things about contacts')}
              />
            </Row>
          </Card>

          <Card title={tr('Limits')} hint={tr('These protect you from spam and surprise bills.')}>
            <Row label={tr('When you reply yourself')} hint={tr('How long the assistant stays quiet in that chat.')}>
              <select
                value={settings.ownerPauseMinutes}
                onChange={(e) => save({ ownerPauseMinutes: Number(e.target.value) })}
                className={FIELD}
              >
                {(OWNER_PAUSES.includes(settings.ownerPauseMinutes) ? OWNER_PAUSES : [settings.ownerPauseMinutes, ...OWNER_PAUSES]).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? tr('Do not pause') : tr('{n} minutes', { n: minutes })}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('Replies per person')} hint={tr('Most replies to one contact in an hour.')}>
              <select
                value={settings.rateLimitPerHour}
                onChange={(e) => save({ rateLimitPerHour: Number(e.target.value) })}
                className={FIELD}
              >
                {rateLimits.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? tr('No limit') : tr('{n} per hour', { n })}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('Daily spending limit')} hint={tr('Replies pause until midnight once reached.')}>
              <select
                value={Number(settings.costLimitDaily)}
                onChange={(e) => save({ costLimitDaily: Number(e.target.value) })}
                className={FIELD}
              >
                {costLimits.map((n) => (
                  <option key={n} value={n}>
                    ${n.toFixed(2)}{' '}{tr('per day')}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('AI model')}>
              <select value={settings.model} onChange={(e) => save({ model: e.target.value })} className={FIELD}>
                {MODEL_OPTIONS.map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
              </select>
            </Row>
          </Card>
          <p className="flex items-start gap-2 text-xs text-muted">
            <LuLock className="mt-0.5 shrink-0" aria-hidden="true" />
            {tr('Only personal chats get replies. Groups, channels and broadcasts are always ignored.')}
          </p>
        </>
      )}

      {tab === 'summary' && (
        <Card title={tr('Daily summary')} hint={tr('A short Bangla recap, sent to your own WhatsApp chat.')}>
          <Row label={tr('Send me a summary')}>
            <Toggle
              label={tr('Daily summary')}
              checked={Boolean(settings.dailySummaryEnabled)}
              onChange={() => save({ dailySummaryEnabled: !settings.dailySummaryEnabled })}
            />
          </Row>
          {Boolean(settings.dailySummaryEnabled) && (
            <>
              <Row label={tr('Time')} hint={schedule.timezone}>
                <input
                  type="time"
                  value={settings.dailySummaryTime}
                  onChange={(e) => setSettings({ ...settings, dailySummaryTime: e.target.value })}
                  onBlur={() => save({ dailySummaryTime: settings.dailySummaryTime })}
                  className={FIELD}
                />
              </Row>
              <Row label={tr('Skip quiet days')} hint={tr('Send nothing when there were no messages.')}>
                <Toggle
                  label={tr('Skip quiet days')}
                  checked={Boolean(settings.dailySummarySkipIfEmpty)}
                  onChange={() => save({ dailySummarySkipIfEmpty: !settings.dailySummarySkipIfEmpty })}
                />
              </Row>
            </>
          )}
          <p className="pt-4 text-xs text-muted">
            {tr('Want one now? Send')}{' '}<span className="font-mono font-semibold text-ink">/summary</span>{' '}{tr('to yourself. Old ones are on the Logs page.')}
          </p>
        </Card>
      )}

      {tab === 'account' && (
        <>
          <Card title={tr('WhatsApp')}>
            <div className="flex flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 font-semibold text-ink">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${status.color}`} />
                  {status.text}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {waInfo?.number ? `+${waInfo.number}` : tr('No account linked')}
                  {waInfo?.name ? ` · ${waInfo.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLogoutError('');
                  setShowLogoutModal(true);
                }}
                disabled={waStatus === 'logging_out' || switchingAccount || loggingOut}
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
              >
                {tr('Log out WhatsApp')}
              </button>
            </div>

            {waStatus === 'qr' && waQr && (
              <div className="mt-4 flex flex-col items-center gap-2 pt-4 text-center">
                {pairingRejectedHint && (
                  <p className="max-w-xs text-xs font-medium text-yellow-700 dark:text-yellow-300">
                    <LuTriangleAlert className="mr-1 inline" aria-hidden="true" />
                    {tr('WhatsApp rejected the last link right after accepting it. Try updating whatsapp-web.js.')}
                  </p>
                )}
                <div className="rounded-2xl border border-line bg-white p-3">
                  <img src={waQr} alt={tr('Scan this QR code with WhatsApp')} className="h-48 w-48" />
                </div>
                <p className="text-xs text-muted">{tr('On your phone: WhatsApp → Linked Devices → Link a Device.')}</p>
              </div>
            )}
          </Card>

          <details className="card p-4 sm:p-6">
            <summary className="cursor-pointer text-sm font-bold text-brand">{tr('Technical details (for troubleshooting)')}</summary>
            {diagnostics ? (
              <div className="mt-3 divide-y divide-line">
                <InfoRow label={tr('WhatsApp')} value={tr(diagnostics.whatsapp.state)} good={connected} />
                <InfoRow label={tr('Auto-reply')} value={tr(diagnostics.autoReply.reason)} good={diagnostics.autoReply.active} />
                <InfoRow
                  label={tr('OpenAI key')}
                  value={diagnostics.env.openaiApiKeyPresent ? tr('added') : tr('MISSING')}
                  good={diagnostics.env.openaiApiKeyPresent}
                />
                <InfoRow
                  label={tr('Today\'s cost')}
                  value={`$${diagnostics.cost.todayEstimated.toFixed(4)} / $${diagnostics.cost.dailyLimit.toFixed(2)}`}
                />
                <InfoRow label={tr('Last message received')} value={formatDiagnosticTime(diagnostics.lastIncomingAt)} />
                <InfoRow label={tr('Last reply sent')} value={formatDiagnosticTime(diagnostics.lastReplyAt)} />
                <InfoRow label={tr('Messages stored')} value={diagnostics.database.messageCount} />
                <InfoRow label={tr('Database file')} value={diagnostics.database.path} />
                <InfoRow label={tr('Running for')} value={tr('{n} min', { n: Math.floor(diagnostics.uptimeSeconds / 60) })} />
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted">{tr('Loading…')}</p>
            )}
          </details>
        </>
      )}

      {notice && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-card md:bottom-8 ${
            notice.error ? 'bg-red-600' : 'bg-emerald-600'
          }`}
        >
          {!notice.error && <LuCheck className="mr-1 inline" aria-hidden="true" />}
          {notice.text}
        </div>
      )}

      {showLogoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-ink">{tr('Log out WhatsApp?')}</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              {tr('{assistant} will stop replying until you scan a new QR code. Your chat history and settings stay.', { assistant })}
            </p>
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-soft p-3.5">
              <input
                type="checkbox"
                checked={clearHistoryCheckbox}
                onChange={(e) => setClearHistoryCheckbox(e.target.checked)}
                disabled={loggingOut}
                className="mt-0.5 h-4 w-4 accent-accent"
              />
              <span className="text-xs font-medium text-ink">{tr('Also delete all chat history and memory')}</span>
            </label>
            {logoutError && <p className="mt-3 text-xs text-red-500">{logoutError}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => !loggingOut && setShowLogoutModal(false)}
                disabled={loggingOut}
                className="rounded-xl border border-line px-4 py-2 text-sm font-medium text-muted hover:bg-soft hover:text-ink disabled:opacity-50"
              >
                {tr('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                disabled={loggingOut}
                className="rounded-xl bg-red-500 px-5 py-2 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
              >
                {loggingOut ? tr('Logging out…') : tr('Log out')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
