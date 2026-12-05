// Every channel and tool on one card: connected or not, each linking to its
// panel on the Account page. Personal accounts see no Facebook or Gmail rows.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LuCalendarDays, LuGlobe, LuMail, LuChevronRight } from 'react-icons/lu';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { useAccount } from '../lib/account.js';
import { tr } from '../lib/i18n.js';
import { ChannelMark } from './ChannelBadge.jsx';

const load = (path) => api.get(path).then(({ data }) => data).catch(() => null);

export default function ConnectionsSummary({ whatsappReady }) {
  const { user } = useAccount();
  const business = user?.accountType === 'business';
  const [state, setState] = useState({ telegram: null, meta: null, account: null, loaded: false });

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      Promise.all([load('/telegram'), load('/meta'), business ? load('/account') : null, load('/widget')]).then(([telegram, meta, account, widget]) => {
        if (alive) setState({ telegram, meta, account, widget, loaded: true });
      });
    refresh();
    const socket = getSocket();
    socket.on('telegram:status', refresh);
    return () => {
      alive = false;
      socket.off('telegram:status', refresh);
    };
  }, [business]);

  const { telegram, meta, account, widget, loaded } = state;
  const pages = meta?.pages || [];
  const metaName = pages.length === 1 ? pages[0].name : pages.length ? tr('{n} Pages', { n: pages.length }) : null;
  const rows = [
    { id: 'whatsapp', name: 'WhatsApp', channel: 'WhatsApp', on: whatsappReady, status: whatsappReady ? tr('Connected') : tr('Not connected') },
    { id: 'telegram', name: 'Telegram', channel: 'Telegram', on: telegram?.state === 'running', status: telegram?.state === 'running' ? tr('Connected') : tr('Not connected') },
    business && { id: 'meta', name: tr('Facebook & Instagram'), channel: 'Messenger', on: pages.length > 0, status: metaName || tr('Not connected') },
    business && { id: 'gmail', name: 'Gmail', icon: LuMail, on: Boolean(account?.gmail?.connected), status: account?.gmail?.connected ? account.gmail.email : tr('Not connected') },
    { id: 'widget', name: tr('Website Widget'), icon: LuGlobe, on: Boolean(widget?.connected), status: widget?.connected ? widget.name : tr('Not connected') },
    { id: 'calendar', name: tr('Google Calendar'), icon: LuCalendarDays, on: Boolean(account?.calendar?.connected), status: account?.calendar?.connected ? account.calendar.email : tr('Not connected') }
  ].filter(Boolean);

  return (
    <section aria-labelledby="connections-title" className="card p-4 sm:p-6">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="connections-title" className="section-title">{tr('Connections')}</h2>
        <Link to="/account" className="text-xs font-semibold text-accent-strong hover:underline">{tr('Manage all')}</Link>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              to={`/account?open=${row.id}`}
              className="flex min-h-[56px] items-center gap-3 rounded-xl border border-line px-3 py-2 transition hover:border-saffron/60 hover:bg-saffron/5"
            >
              {row.channel ? <ChannelMark channel={row.channel} size={30} /> : <row.icon className="h-7 w-7 shrink-0 text-accent-strong" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{row.name}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${row.on ? 'bg-emerald-500' : 'bg-line'}`} aria-hidden="true" />
                  <span className="truncate">{loaded || row.id === 'whatsapp' ? row.status : tr('Loading…')}</span>
                </span>
              </span>
              <LuChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
