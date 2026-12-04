// Facebook Pages and their Instagram accounts, connected through Meta's login.
// The page tokens stay on the server; this only lists and removes pages.
import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

export const META_RESULTS = {
  connected: { text: 'Facebook Page connected.' },
  cancelled: { text: 'Connecting was cancelled.', error: true },
  expired: { text: 'That took too long. Please try connecting again.', error: true },
  'no-pages': { text: 'No Facebook Page was shared. Connect again and choose at least one Page.', error: true },
  taken: { text: 'That Page is already connected to another Sheuli account.', error: true },
  failed: { text: 'Facebook did not finish connecting. Please try again.', error: true },
  'business-only': { text: 'Facebook Page and Instagram are for business accounts. Switch to Business to connect a Page.', error: true },
  unavailable: { text: 'Facebook and Instagram are not set up on this server yet.', error: true }
};

export function useMeta() {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      api
        .get('/meta')
        .then(({ data }) => {
          setInfo(data);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  return { info, failed, load };
}

export function metaStateLabel(meta) {
  if (meta.failed) return tr('Not available right now');
  if (!meta.info) return tr('Loading…');
  const n = meta.info.pages.length;
  if (!n) return tr('Not connected');
  return n === 1 ? meta.info.pages[0].name : tr('{n} Pages', { n });
}

export default function MetaCard({ meta, onNotice }) {
  const [busy, setBusy] = useState('');
  const { info } = meta;
  if (!info) return null;

  const remove = async (page) => {
    if (!window.confirm(tr('Disconnect {name}? Sheuli stops answering its Messenger and Instagram messages.', { name: page.name }))) return;
    setBusy(page.id);
    try {
      await api.delete(`/meta/pages/${encodeURIComponent(page.id)}`);
      onNotice({ text: tr('Disconnected') });
      await meta.load();
    } catch (err) {
      onNotice({ text: tr(err.response?.data?.error || 'Could not save. Please try again.'), error: true });
    } finally {
      setBusy('');
    }
  };

  if (!info.available) return <p className="text-sm text-muted">{tr('Facebook and Instagram are not set up on this server yet.')}</p>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {tr('Answers messages sent to your Facebook Page, and to the Instagram business account linked to it. Replies go out only within 24 hours of the customer’s last message.')}
      </p>
      {info.pages.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {info.pages.map((page) => (
            <li key={page.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{page.name}</p>
                <p className="text-xs text-muted">
                  {page.instagram?.username ? tr('Messenger and Instagram @{username}', { username: page.instagram.username }) : tr('Messenger only. No Instagram account is linked to this Page.')}
                </p>
              </div>
              <button type="button" disabled={busy === page.id} onClick={() => remove(page)} className="btn-secondary px-4">
                {tr('Disconnect')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <a href="/api/meta/connect" className="btn-primary inline-flex px-5">
        {info.pages.length ? tr('Connect another Page') : tr('Connect Facebook Page')}
      </a>
    </div>
  );
}
