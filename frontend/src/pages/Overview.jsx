import { LuFlower2, LuMoon, LuHouse, LuBus, LuShoppingCart, LuCoffee, LuClapperboard, LuScissors, LuFootprints, LuBatteryLow, LuHospital, LuCloudRain, LuPartyPopper, LuCupSoda, LuBrush, LuPhone, LuPlugZap, LuBookOpen, LuTent, LuBrain, LuSchool, LuBookMarked, LuNotebookPen, LuFlaskConical, LuBriefcase, LuCode, LuMoonStar, LuUtensils, LuBed, LuCar, LuDumbbell, LuGamepad2, LuPlane, LuBan, LuBuilding2, LuTarget, LuPresentation, LuMonitor, LuSandwich, LuAlarmClock, LuLaptop, LuTreePalm, LuMessageCircle, LuReply, LuUsers, LuWallet, LuTriangleAlert } from 'react-icons/lu';
import { useAssistantName } from '../lib/identity.js';
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import Reminders from '../components/Reminders.jsx';
import { tr, language, dateLocale } from '../lib/i18n.js';
import { useMoney } from '../lib/money.js';
import DashboardCharts from '../components/DashboardCharts.jsx';
import ConnectionsSummary from '../components/ConnectionsSummary.jsx';

const STATUS_LABEL = {
  initializing: { text: tr('Starting up…'), color: 'bg-yellow-400' },
  qr: { text: tr('Waiting for QR scan'), color: 'bg-yellow-400' },
  authenticated: { text: tr('Authenticated — starting up…'), color: 'bg-blue-400' },
  loading: { text: tr('Authenticated — loading chats…'), color: 'bg-blue-400' },
  ready: { text: tr('Connected'), color: 'bg-emerald-400' },
  connected: { text: tr('Connected'), color: 'bg-emerald-400' },
  disconnected: { text: tr('Disconnected — reconnecting'), color: 'bg-red-400' },
  auth_failure: { text: tr('Authentication failed'), color: 'bg-red-400' },
  logging_out: { text: tr('Logging out…'), color: 'bg-yellow-400' },
  needs_qr: { text: tr('Preparing a fresh QR to reconnect…'), color: 'bg-yellow-400' }
};

// FIX 4: distinct copy for the account-switch window (before the fresh QR is
// ready) and for the loop-guard recovery case (QR is ready, but it took a
// failed auto-recovery to get there).
function getStatusDisplay(status, percent, switchingAccount, sessionRecoveryFailed) {
  if (switchingAccount && status !== 'qr') {
    return { text: tr('Switching account — preparing a fresh QR…'), color: 'bg-yellow-400' };
  }
  if (status === 'qr' && sessionRecoveryFailed) {
    return { text: tr('Session couldn\'t be restored — scan the QR below to reconnect.'), color: 'bg-red-400' };
  }
  if (status === 'loading') {
    return {
      text: tr('Authenticated — loading chats… {percent}%', { percent: percent || 0 }),
      color: 'bg-blue-400'
    };
  }
  return STATUS_LABEL[status] || STATUS_LABEL.initializing;
}

// One figure in the "today" ledger.
function Figure({ icon: Icon, label, value, children }) {
  return (
    <div className="bg-card p-4 sm:px-6 sm:py-5">
      <p className="flex items-center gap-2 text-xs font-medium text-muted">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {label}
      </p>
      <p className="mt-2 break-all text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">{value}</p>
      {children}
    </div>
  );
}

const MODE_OPTIONS = [
  { id: 'normal', label: tr('Normal'), icon: LuFlower2 },
  { id: 'sleep', label: tr('Sleep'), icon: LuMoon },
  { id: 'home', label: tr('At Home'), icon: LuHouse },
  { id: 'commute', label: tr('Commute'), icon: LuBus },
  { id: 'shopping', label: tr('Market'), icon: LuShoppingCart },
  { id: 'adda', label: tr('Adda'), icon: LuCoffee },
  { id: 'movie', label: tr('Movie'), icon: LuClapperboard },
  { id: 'barber', label: tr('Salon'), icon: LuScissors },
  { id: 'errands', label: tr('Errands'), icon: LuFootprints },
  { id: 'lowbat', label: tr('Low Bat'), icon: LuBatteryLow },
  { id: 'medical', label: tr('Medical'), icon: LuHospital },
  { id: 'rainy', label: tr('Rainy/Jam'), icon: LuCloudRain },
  { id: 'party', label: tr('Party'), icon: LuPartyPopper },
  { id: 'teabreak', label: tr('Tea Break'), icon: LuCupSoda },
  { id: 'chores', label: tr('Chores'), icon: LuBrush },
  { id: 'oncall', label: tr('On Call'), icon: LuPhone },
  { id: 'charging', label: tr('Charging'), icon: LuPlugZap },
  { id: 'reading', label: tr('Reading'), icon: LuBookOpen },
  { id: 'outdoors', label: tr('Outdoors'), icon: LuTent },
  { id: 'thinking', label: tr('Thinking'), icon: LuBrain },
  { id: 'class', label: tr('Class'), icon: LuSchool },
  { id: 'study', label: tr('Study'), icon: LuBookMarked },
  { id: 'exam', label: tr('Exam'), icon: LuNotebookPen },
  { id: 'lab', label: tr('Lab'), icon: LuFlaskConical },
  { id: 'meeting', label: tr('Meeting'), icon: LuBriefcase },
  { id: 'coding', label: tr('Coding'), icon: LuCode },
  { id: 'prayer', label: tr('Prayer'), icon: LuMoonStar },
  { id: 'dining', label: tr('Dining'), icon: LuUtensils },
  { id: 'resting', label: tr('Resting'), icon: LuBed },
  { id: 'driving', label: tr('Driving'), icon: LuCar },
  { id: 'workout', label: tr('Gym'), icon: LuDumbbell },
  { id: 'gaming', label: tr('Gaming'), icon: LuGamepad2 },
  { id: 'travel', label: tr('Travel'), icon: LuPlane },
  { id: 'dnd', label: tr('DND'), icon: LuBan },
  { id: 'office', label: tr('At Office'), icon: LuBuilding2 },
  { id: 'focus', label: tr('Focus Work'), icon: LuTarget },
  { id: 'presentation', label: tr('Presentation'), icon: LuPresentation },
  { id: 'onlinemeeting', label: tr('Online Meet'), icon: LuMonitor },
  { id: 'lunch', label: tr('Lunch Break'), icon: LuSandwich },
  { id: 'deadline', label: tr('Deadline'), icon: LuAlarmClock },
  { id: 'wfh', label: tr('Work From Home'), icon: LuLaptop },
  { id: 'leave', label: tr('On Leave'), icon: LuTreePalm }
];

const CATEGORIES = [
  { id: 'office', label: tr('Office'), modes: 'office focus presentation onlinemeeting meeting coding lunch deadline wfh leave oncall' },
  { id: 'personal', label: tr('Personal') },
  { id: 'student', label: tr('Student'), modes: 'class study exam lab reading' },
  { id: 'travel', label: tr('Travel'), modes: 'commute driving travel outdoors rainy' }
];

// Anything not listed under another category is "Personal". Office keeps the order above.
function modesIn(categoryId) {
  const normal = MODE_OPTIONS[0];
  const category = CATEGORIES.find((c) => c.id === categoryId);
  if (category.modes) {
    return [normal, ...category.modes.split(' ').map((id) => MODE_OPTIONS.find((m) => m.id === id))];
  }
  const elsewhere = CATEGORIES.flatMap((c) => c.modes?.split(' ') || []);
  return MODE_OPTIONS.filter((m) => !elsewhere.includes(m.id));
}

function categoryOf(modeId) {
  return CATEGORIES.find((c) => c.modes?.split(' ').includes(modeId))?.id || 'personal';
}

const DURATIONS = [
  { minutes: 0, label: tr('Until I change it') },
  { minutes: 30, label: tr('30 min') },
  { minutes: 60, label: tr('1 hour') },
  { minutes: 120, label: tr('2 hours') },
  { minutes: 240, label: tr('4 hours') }
];

function formatInZone(iso, timezone) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleTimeString(language === 'bn' ? 'bn-BD' : 'en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

export default function Overview() {
  const assistant = useAssistantName();
  const { money } = useMoney();
  const [connection, setConnection] = useState('initializing');
  const [loadingPercent, setLoadingPercent] = useState(0);
  const [info, setInfo] = useState(null);
  const [qr, setQr] = useState(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [sessionRecoveryFailed, setSessionRecoveryFailed] = useState(false);
  const [pairingRejectedHint, setPairingRejectedHint] = useState(false);
  const [stats, setStats] = useState({
    messagesReceived: 0,
    repliesSent: 0,
    activeConversations: 0,
    estimatedCostToday: 0,
    costLimitDaily: 0.5,
    costLimitReached: false
  });
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [activeMode, setActiveMode] = useState('normal');
  const [toggling, setToggling] = useState(false);
  const [modeUntil, setModeUntil] = useState('');
  const [duration, setDuration] = useState(0);
  const [category, setCategory] = useState('office');
  const [scheduleStatus, setScheduleStatus] = useState({ mode: 'manual', active: false });

  const fetchStatus = async () => {
    try {
      const { data } = await api.get('/status');
      setConnection(data.connection);
      if (data.loadingPercent !== undefined) setLoadingPercent(data.loadingPercent);
      if (data.info !== undefined) setInfo(data.info);
      setSwitchingAccount(Boolean(data.switchingAccount));
      setSessionRecoveryFailed(Boolean(data.sessionRecoveryFailed));
      setPairingRejectedHint(Boolean(data.pairingRejectedHint));
      setStats(data.stats);
      if (data.qr) {
        setQr(data.qr);
      }
      if (
        data.connection === 'authenticated' ||
        data.connection === 'loading' ||
        data.connection === 'ready' ||
        data.connection === 'connected' ||
        data.connection === 'logging_out'
      ) {
        setQr(null);
      }
    } catch {
      // ignore, socket will keep us updated
    }
  };

  const applyMode = (data) => {
    if (data.activeMode) setActiveMode(data.activeMode);
    setModeUntil(data.modeUntil || '');
  };

  const fetchSettings = async () => {
    const { data } = await api.get('/settings');
    setAutoReplyEnabled(Boolean(data.autoReplyEnabled));
    applyMode(data);
    return data;
  };

  const changeMode = async (modeKey, minutes = duration) => {
    setActiveMode(modeKey);
    try {
      const { data } = await api.put('/settings', { activeMode: modeKey, modeMinutes: minutes });
      applyMode(data);
    } catch {
      fetchSettings();
    }
  };

  // Picking a time also restarts the timer on the mode already running.
  const changeDuration = (minutes) => {
    setDuration(minutes);
    if (activeMode !== 'normal') changeMode(activeMode, minutes);
  };

  const fetchSchedule = async () => {
    const { data } = await api.get('/settings/schedule');
    setScheduleStatus(data.status);
  };

  useEffect(() => {
    fetchStatus();
    // Open on the category holding the current mode.
    fetchSettings().then((data) => data.activeMode !== 'normal' && setCategory(categoryOf(data.activeMode)));
    fetchSchedule();

    const socket = getSocket();
    const onStatus = (details) => {
      const st = typeof details === 'string' ? details : details?.status || details?.connection || 'initializing';
      setConnection(st);
      if (details && typeof details === 'object') {
        if (details.loadingPercent !== undefined) setLoadingPercent(details.loadingPercent);
        if (details.info !== undefined) setInfo(details.info);
        setSwitchingAccount(Boolean(details.switchingAccount));
        setSessionRecoveryFailed(Boolean(details.sessionRecoveryFailed));
        setPairingRejectedHint(Boolean(details.pairingRejectedHint));
      }
      if (
        st === 'authenticated' ||
        st === 'loading' ||
        st === 'ready' ||
        st === 'connected' ||
        st === 'logging_out'
      ) {
        setQr(null);
      }
    };
    const onQr = ({ qr: qrData }) => setQr(qrData);
    const onSettings = (settings) => {
      setAutoReplyEnabled(Boolean(settings.autoReplyEnabled));
      applyMode(settings);
    };
    const onScheduleStatus = (status) => setScheduleStatus(status);
    const onStatsUpdated = () => fetchStatus();

    socket.on('whatsapp:status', onStatus);
    socket.on('whatsapp:qr', onQr);
    socket.on('settings:updated', onSettings);
    socket.on('schedule:status', onScheduleStatus);
    socket.on('stats:updated', onStatsUpdated);
    socket.on('message:new', onStatsUpdated);

    const interval = setInterval(() => {
      fetchStatus();
      fetchSettings().catch(() => {}); // notices a timed mode ending
    }, 15000);

    return () => {
      socket.off('whatsapp:status', onStatus);
      socket.off('whatsapp:qr', onQr);
      socket.off('settings:updated', onSettings);
      socket.off('schedule:status', onScheduleStatus);
      socket.off('stats:updated', onStatsUpdated);
      socket.off('message:new', onStatsUpdated);
      clearInterval(interval);
    };
  }, []);

  const toggleAutoReply = async () => {
    if (scheduleStatus.mode === 'schedule') return;
    setToggling(true);
    try {
      const { data } = await api.put('/settings', { autoReplyEnabled: !autoReplyEnabled });
      setAutoReplyEnabled(Boolean(data.autoReplyEnabled));
    } finally {
      setToggling(false);
    }
  };

  const statusInfo = getStatusDisplay(connection, loadingPercent, switchingAccount, sessionRecoveryFailed);
  const isScheduleMode = scheduleStatus.mode === 'schedule';
  const needsLink = connection === 'qr' && Boolean(qr);
  const active = isScheduleMode ? scheduleStatus.active : autoReplyEnabled;
  const nextChangeLabel = isScheduleMode ? formatInZone(scheduleStatus.nextChangeAt, scheduleStatus.timezone) : null;

  let subtitle;
  if (isScheduleMode) {
    subtitle = active
      ? nextChangeLabel
        ? tr('Scheduled until {time}', { time: nextChangeLabel })
        : tr('Active on schedule')
      : nextChangeLabel
        ? tr('Will wake at {time}', { time: nextChangeLabel })
        : tr('Resting on schedule');
  } else {
    subtitle = active
      ? tr('Auto-replies are active for incoming chats.')
      : needsLink
        ? tr('Link your WhatsApp with the code below, then turn this on.')
        : tr('Turn this on so {assistant} can reply while you’re away.', { assistant });
  }

  const modeLabel = MODE_OPTIONS.find((m) => m.id === activeMode)?.label || activeMode;
  const linked = connection === 'connected' || connection === 'ready';
  const spentShare = stats.costLimitDaily > 0 ? Math.min(100, (stats.estimatedCostToday / stats.costLimitDaily) * 100) : 0;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="page-title">{tr('Dashboard')}</h1>
        <p className="page-lede">{new Date().toLocaleDateString(dateLocale, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>

      {stats.costLimitReached && (
        <div className="rounded-2xl border border-yellow-500/40 bg-yellow-400/10 px-4 py-3 text-sm text-yellow-800 dark:text-yellow-200">
          <LuTriangleAlert className="mr-1 inline" aria-hidden="true" />
          {tr('Today’s spending limit ({amount}) is reached, so auto-replies are paused until midnight. Raise the limit in Settings to turn {assistant} back on sooner.', { amount: money(stats.costLimitDaily), assistant })}
        </div>
      )}

      {/* The first question the page answers: is it replying right now? */}
      <section className="band">
        <div className="flex items-start justify-between gap-4 p-5 sm:items-center sm:px-8 sm:py-7">
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-[32px]">
              {active ? tr('{assistant} is awake', { assistant }) : tr('{assistant} is resting', { assistant })}
            </h2>
            <p className="mt-1.5 max-w-xl text-sm text-white/75">{subtitle}</p>
            {isScheduleMode && <p className="mt-1 text-sm text-white/75">{tr('Schedule mode is in control right now.')}</p>}
          </div>
          <button
            type="button"
            role="switch"
            onClick={toggleAutoReply}
            disabled={toggling || isScheduleMode}
            aria-checked={active}
            aria-label={tr('Auto-reply')}
            title={isScheduleMode ? tr('Switch to manual mode in Settings to control this toggle') : undefined}
            className={`relative h-11 w-20 shrink-0 rounded-full transition-colors duration-300 disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'bg-saffron' : 'bg-white/20'}`}
          >
            <span className={`absolute left-0 top-1 h-9 w-9 rounded-full bg-white shadow transition-transform duration-300 ${active ? 'translate-x-10' : 'translate-x-1'}`} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 border-t border-white/15 px-5 py-3 text-sm sm:px-8">
          <p className="flex min-w-0 items-center gap-2">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusInfo.color}`} aria-hidden="true" />
            <span className="font-medium">WhatsApp: {statusInfo.text}</span>
            {linked && info?.number && <span className="text-white/70">+{info.number}</span>}
          </p>
          <a href="#modes" className="font-medium underline decoration-white/40 underline-offset-4 hover:decoration-white">
            {tr('Mode: {mode}', { mode: modeLabel })}
            {modeUntil && ` (${formatInZone(modeUntil, scheduleStatus.timezone)})`}
          </a>
        </div>
      </section>

      <ConnectionsSummary whatsappReady={linked} />

      <Reminders />

      {connection === 'qr' && qr && (
        <section className="card flex flex-col items-center gap-3 p-5 text-center">
          <h2 className="section-title">{tr('Link your WhatsApp')}</h2>
          {sessionRecoveryFailed && (
            <p className="text-sm font-medium text-red-700 dark:text-red-300">
              {tr('Session couldn\'t be restored — scan the QR below to reconnect.')}
            </p>
          )}
          {pairingRejectedHint && (
            <p className="max-w-xs text-xs font-medium text-yellow-700 dark:text-yellow-300">
              <LuTriangleAlert className="mr-1 inline" aria-hidden="true" />
          {tr('WhatsApp linked the device, then dropped it straight away. Wait a minute, then scan the new code. If it keeps happening, contact support.')}
            </p>
          )}
          <div className="rounded-2xl border border-line bg-white p-3 shadow-card">
            <img src={qr} alt={tr('Scan this QR code with WhatsApp')} width={208} height={208} className="h-52 w-52 max-w-full" />
          </div>
          <p className="max-w-xs text-sm text-muted">{tr('In WhatsApp, open Linked Devices → Link a Device and scan this code. A new code appears about every minute.')}</p>
        </section>
      )}

      {!needsLink && (
      <section aria-labelledby="today-title" className="card overflow-hidden">
        <h2 id="today-title" className="border-b border-line px-4 py-3 text-base font-semibold text-ink sm:px-6">{tr('Today at a glance')}</h2>
        {/* The 1px gap over a line-coloured grid draws the dividers at every width. */}
        <div className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
          <Figure icon={LuMessageCircle} label={tr('Messages')} value={stats.messagesReceived} />
          <Figure icon={LuReply} label={tr('Replies sent')} value={stats.repliesSent} />
          <Figure icon={LuUsers} label={tr('Active chats')} value={stats.activeConversations} />
          <Figure icon={LuWallet} label={tr('Spent today')} value={money(stats.estimatedCostToday)}>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-soft" aria-hidden="true">
              <div className="h-full rounded-full bg-accent" style={{ width: `${spentShare}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted">{tr('of {amount} daily limit', { amount: money(stats.costLimitDaily) })}</p>
          </Figure>
        </div>
      </section>

      )}

      {!needsLink && <DashboardCharts />}

      {/* Mode selector */}
      <section id="modes" className="card scroll-mt-20 p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">{tr('What are you doing?')}</h2>
          <span className="rounded-full bg-saffron/10 px-3 py-1 text-xs font-semibold text-accent-strong">
            {modeLabel}
            {modeUntil && ` · ${formatInZone(modeUntil, scheduleStatus.timezone)}`}
          </span>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="card grid w-full grid-cols-4 gap-1 p-1 sm:w-auto">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={`rounded-xl px-3 py-2 text-xs font-semibold sm:px-5 sm:text-sm ${
                  category === c.id ? 'bg-accent text-white' : 'text-muted hover:bg-soft hover:text-ink'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <label className="flex w-full items-center gap-2 text-sm font-semibold text-ink sm:w-auto">
            {tr('For how long?')}
            <select
              value={duration}
              onChange={(e) => changeDuration(Number(e.target.value))}
              className="flex-1 rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink outline-none ring-accent/50 focus:ring-2"
            >
              {DURATIONS.map((d) => (
                <option key={d.minutes} value={d.minutes}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 xl:grid-cols-8">
          {modesIn(category).map((item) => {
            const selected = activeMode === item.id;
            return (
              <button
                key={item.id}
                onClick={() => changeMode(item.id)}
                aria-pressed={selected}
                className={`flex min-h-[4.75rem] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center text-xs font-medium transition-colors ${
                  selected
                    ? 'border-accent bg-accent text-white'
                    : 'border-line bg-card text-ink hover:border-saffron/60 hover:bg-saffron/5'
                }`}
              >
                <item.icon className={`h-6 w-6 ${selected ? '' : 'text-accent-strong'}`} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
