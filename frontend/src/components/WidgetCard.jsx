import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

export function useWidget() {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/widget');
      setInfo(data);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { info, failed, reload: load };
}

export function widgetStateLabel(w) {
  if (w.failed) return tr('Not available right now');
  if (!w.info) return tr('Loading…');
  if (w.info.connected) return tr('Connected');
  return tr('Not connected');
}

export default function WidgetCard({ widget, onNotice }) {
  const { info, reload } = widget;
  const [name, setName] = useState('');
  const [domains, setDomains] = useState('');
  const [busy, setBusy] = useState(false);

  const connect = async (e) => {
    e.preventDefault();
    if (!name.trim() || !domains.trim()) return;
    setBusy(true);
    try {
      const { data } = await api.post('/widget/connect', { name: name.trim(), domains: domains.trim() });
      onNotice({ text: tr('Widget connected!') });
      await reload();
    } catch (err) {
      onNotice({ text: tr(err.response?.data?.error || 'Could not connect.'), error: true });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm(tr('Disconnect the website widget?'))) return;
    try {
      await api.delete('/widget');
      onNotice({ text: tr('Widget disconnected.') });
      await reload();
    } catch (err) {
      onNotice({ text: tr(err.response?.data?.error || 'Could not disconnect.'), error: true });
    }
  };

  if (!info) return null;

  if (info.connected) {
    const proto = window.location.protocol;
    const host = window.location.host;
    const script = `<script src="${proto}//${host}/widget/loader.js" data-widget-id="${info.widgetId}" async></script>`;
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">{tr('Widget is active on')}: <strong>{info.name}</strong></p>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted">{tr('Embed script')}</label>
          <div className="flex gap-2">
            <code className="block flex-1 overflow-x-auto rounded-lg bg-soft px-3 py-2 text-xs text-ink">{script}</code>
            <button
              type="button"
              onClick={() => { navigator.clipboard.writeText(script); onNotice({ text: tr('Copied!') }); }}
              className="btn-secondary shrink-0 px-3 text-xs"
            >{tr('Copy')}</button>
          </div>
        </div>
        <p className="text-xs text-muted">{tr('Domains')}: {info.domains}</p>
        <button type="button" onClick={disconnect} className="btn-secondary px-4">{tr('Disconnect')}</button>
      </div>
    );
  }

  return (
    <form onSubmit={connect} className="space-y-3">
      <p className="text-sm text-muted">{tr('Add a chat widget to your website. Visitors can message your assistant directly.')}</p>
      <div>
        <label className="mb-1 block text-xs font-medium text-muted">{tr('Website name')}</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('My Website')} className="input" required />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-muted">{tr('Domains')}</label>
        <input type="text" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="example.com, www.example.com" className="input" required />
        <p className="mt-1 text-xs text-muted">{tr('Comma-separated. Use * to allow all domains.')}</p>
      </div>
      <button type="submit" disabled={busy} className="btn-primary px-6">{tr('Connect')}</button>
    </form>
  );
}
