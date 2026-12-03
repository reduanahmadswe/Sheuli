// WhatsApp link status, QR code, log out and troubleshooting details. Used on
// the Connections page, so linking WhatsApp happens next to the other channels.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LuTriangleAlert } from 'react-icons/lu';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { useAssistantName } from '../lib/identity.js';
import { tr, dateLocale } from '../lib/i18n.js';
import { formatPoints } from '../lib/account.js';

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

function InfoRow({ label, value, good }) {
  const tone = good === undefined ? 'text-ink' : good ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300';
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-muted">{label}</span>
      <span className={`min-w-0 break-all text-right font-medium ${tone}`}>{value}</span>
    </div>
  );
}

export default function WhatsAppCard() {
  const assistant = useAssistantName();
  const navigate = useNavigate();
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
      socket.off('whatsapp:status', onWaStatus);
      socket.off('whatsapp:qr', onWaQr);
    };
  }, []);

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

  const status = getStatusDisplay(waStatus, loadingPercent, switchingAccount, sessionRecoveryFailed);
  const connected = waStatus === 'ready' || waStatus === 'connected';

  return (
    <div>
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

    <details className="mt-4 rounded-xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-semibold text-brand">{tr('Technical details (for troubleshooting)')}</summary>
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
            value={`${formatPoints(diagnostics.cost.todayEstimated)} / ${formatPoints(diagnostics.cost.dailyLimit)}`}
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
    {showLogoutModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 shadow-2xl">
          <h3 className="text-lg font-semibold text-ink">{tr('Log out WhatsApp?')}</h3>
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
