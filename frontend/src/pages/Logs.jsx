import { LuChevronUp, LuChevronDown } from 'react-icons/lu';
import { useAssistantName } from '../lib/identity.js';
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { getDisplayName, isTelegramId } from '../lib/formatContact.js';
import Insights from '../components/Insights.jsx';
import { tr, dateLocale } from '../lib/i18n.js';

const STATUS_OPTIONS = [
  'all',
  'received',
  'replied',
  'owner',
  'skipped-owner-active',
  'reacted',
  'welcome',
  'drafted',
  'skipped',
  'skipped-not-whitelisted',
  'rate_limited',
  'blacklisted',
  'skipped-outside-schedule',
  'skipped-cost-limit',
  'skipped-no-credit',
  'skipped-group',
  'skipped-channel',
  'skipped-broadcast',
  'skipped-status',
  'skipped-self',
  'skipped-unknown-chat-type',
  'error'
];

const STATUS_STYLE = {
  received: 'bg-line text-muted',
  replied: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  owner: 'bg-saffron/15 text-accent-strong',
  'skipped-owner-active': 'bg-line text-muted',
  reacted: 'bg-line text-muted',
  welcome: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'skipped-not-whitelisted': 'bg-line text-muted',
  drafted: 'bg-saffron/15 text-accent-strong',
  skipped: 'bg-line text-muted',
  rate_limited: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  blacklisted: 'bg-red-500/15 text-red-700 dark:text-red-300',
  'skipped-outside-schedule': 'bg-saffron/15 text-accent-strong',
  'skipped-cost-limit': 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  'skipped-no-credit': 'bg-red-500/15 text-red-700 dark:text-red-300',
  'skipped-group': 'bg-line text-muted',
  'skipped-channel': 'bg-line text-muted',
  'skipped-broadcast': 'bg-line text-muted',
  'skipped-status': 'bg-line text-muted',
  'skipped-self': 'bg-line text-muted',
  'skipped-unknown-chat-type': 'bg-line text-muted',
  error: 'bg-red-500/15 text-red-700 dark:text-red-300'
};

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso.replace(' ', 'T') + 'Z').toLocaleString(dateLocale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return iso;
  }
}

function SummaryRow({ summary, expanded, onToggle }) {
  const preview = (summary.content || '').split('\n')[0];
  return (
    <div className="border-b border-line last:border-none">
      <button
        onClick={onToggle}
        className="flex w-full flex-col gap-2 px-4 py-3 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4 transition-colors hover:bg-soft"
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">{formatDate(summary.created_at)}</p>
          <p className="truncate text-xs text-muted">{preview}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs text-muted">
          <span>{summary.contact_count}{' '}{tr('contacts')}</span>
          <span>{summary.message_count}{' '}{tr('msgs')}</span>
          <span className="rounded-full bg-line px-2 py-0.5">{summary.trigger}</span>
          <span className="text-muted">{expanded ? <LuChevronUp aria-hidden="true" /> : <LuChevronDown aria-hidden="true" />}</span>
        </div>
      </button>
      {expanded && (
        <div className="whitespace-pre-wrap px-4 pb-4 font-bengali text-sm text-ink">{summary.content}</div>
      )}
    </div>
  );
}

export default function Logs() {
  const assistant = useAssistantName();
  const [tab, setTab] = useState('logs');

  const [logs, setLogs] = useState([]);
  const [status, setStatus] = useState('all');
  const [platform, setPlatform] = useState('all');
  const [loading, setLoading] = useState(true);

  const [summaries, setSummaries] = useState([]);
  const [summariesLoading, setSummariesLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  const load = async (statusFilter, platformFilter) => {
    setLoading(true);
    try {
      const { data } = await api.get('/logs', {
        params: {
          status: statusFilter === 'all' ? undefined : statusFilter,
          platform: platformFilter === 'all' ? undefined : platformFilter,
          limit: 200
        }
      });
      setLogs(data);
    } finally {
      setLoading(false);
    }
  };

  const loadSummaries = async () => {
    setSummariesLoading(true);
    try {
      const { data } = await api.get('/summaries', { params: { limit: 60 } });
      setSummaries(data);
    } finally {
      setSummariesLoading(false);
    }
  };

  useEffect(() => {
    load(status, platform);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, platform]);

  useEffect(() => {
    if (tab === 'summaries') loadSummaries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">{tr('Logs')}</h1>
          <p className="text-sm text-muted">{tr('Every message event {assistant} has recorded, and its daily summaries.', { assistant })}</p>
        </div>
        {tab === 'logs' && (
          <div className="flex flex-wrap gap-2">
            <select
              value={platform}
              aria-label={tr('Channel')}
              onChange={(e) => setPlatform(e.target.value)}
              className="rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink outline-none"
            >
              <option value="all">{tr('All channels')}</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="telegram">Telegram</option>
            </select>
            <select
              value={status}
              aria-label={tr('Status')}
              onChange={(e) => setStatus(e.target.value)}
              className="rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink outline-none"
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s === 'all' ? tr('All statuses') : tr(s.replace('_', ' '))}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="inline-flex w-fit rounded-xl border border-line bg-soft p-1">
        {[
          { key: 'logs', label: tr('Logs') },
          { key: 'summaries', label: tr('Summaries') },
          { key: 'insights', label: tr('Insights') }
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key ? 'bg-accent text-white' : 'text-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'logs' && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-card shadow-card">
          <table className="stack-table w-full text-left text-sm sm:min-w-[720px]">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-4 py-3">{tr('Time')}</th>
                <th className="px-4 py-3">{tr('Contact')}</th>
                <th className="px-4 py-3">{tr('Direction')}</th>
                <th className="px-4 py-3">{tr('Message')}</th>
                <th className="px-4 py-3">{tr('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} className="border-b border-line last:border-none">
                  <td data-label="Time" className="whitespace-nowrap px-4 py-3 text-muted">{formatDate(log.created_at)}</td>
                  <td data-label="Contact" className="px-4 py-3 text-ink">
                    <span>{getDisplayName(log.contact_name, null, log.contact_id)}</span>
                    <span className="block text-xs text-muted">{isTelegramId(log.contact_id) ? 'Telegram' : 'WhatsApp'}</span>
                  </td>
                  <td data-label="Direction" className="px-4 py-3 text-muted">{log.direction === 'in' ? tr('Received') : tr('Sent')}</td>
                  <td data-label="Message" className="px-4 py-3 text-muted sm:max-w-xs sm:truncate" title={log.body}>
                    {log.body || '—'}
                  </td>
                  <td data-label="Status" className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs ${STATUS_STYLE[log.status] || 'bg-line text-muted'}`}
                    >
                      {tr(log.status.replace('_', ' '))}
                    </span>
                  </td>
                </tr>
              ))}
              {!loading && logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    {tr('No logs yet.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'insights' && <Insights />}

      {tab === 'summaries' && (
        <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-card">
          {summaries.map((s) => (
            <SummaryRow
              key={s.id}
              summary={s}
              expanded={expandedId === s.id}
              onToggle={() => setExpandedId((prev) => (prev === s.id ? null : s.id))}
            />
          ))}
          {!summariesLoading && summaries.length === 0 && (
            <p className="px-4 py-8 text-center text-muted">
              {tr('No summaries yet — the first one appears after the first daily summary.')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
