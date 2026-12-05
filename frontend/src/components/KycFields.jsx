// The details the assistant asks a customer for before an order.
import { useEffect, useState } from 'react';
import { LuPlus, LuTrash2 } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

const BUILTIN = [
  ['name', tr('Name')],
  ['phone', tr('Phone number')],
  ['address', tr('Delivery address')]
];
const MAX_EXTRA = 8;

export default function KycFields() {
  const [settings, setSettings] = useState(null);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (request) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await request();
      setSettings(data.settings);
      return true;
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not save.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    run(() => api.get('/orders/settings'));
  }, []);

  if (!settings) return <p className={error ? 'text-sm text-red-700 dark:text-red-300' : 'animate-pulse text-muted'}>{error || tr('Loading…')}</p>;

  const save = (changes) => run(() => api.put('/orders/settings', changes));
  const add = async (e) => {
    e.preventDefault();
    const field = extra.trim();
    if (field && (await save({ extraFields: [...settings.extraFields, field] }))) setExtra('');
  };

  return (
    <section className="card space-y-4 p-4 sm:p-6">
      <div>
        <h2 className="section-title">{tr('Customer details')}</h2>
        <p className="mt-1.5 text-sm text-muted">{tr('Your assistant asks for these before it places an order. Product and quantity are always asked.')}</p>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {BUILTIN.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" className="h-4 w-4 accent-orange-600" disabled={busy} checked={settings.collect[key]} onChange={(e) => save({ collect: { [key]: e.target.checked } })} />
            {label}
          </label>
        ))}
      </div>
      {settings.extraFields.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {settings.extraFields.map((field) => (
            <li key={field} className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-ink">
              <span className="break-words">{field}</span>
              <button type="button" disabled={busy} aria-label={`${tr('Remove')} ${field}`} onClick={() => save({ extraFields: settings.extraFields.filter((f) => f !== field) })} className="rounded-lg p-2 text-muted hover:bg-soft hover:text-ink">
                <LuTrash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {settings.extraFields.length < MAX_EXTRA && (
        <form onSubmit={add} className="flex gap-2">
          <input className="input" maxLength={40} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={tr('Another detail, such as Size')} aria-label={tr('Another detail, such as Size')} />
          <button type="submit" disabled={busy || !extra.trim()} className="btn-secondary flex shrink-0 items-center gap-2 px-4">
            <LuPlus className="h-4 w-4" aria-hidden="true" />
            {tr('Add')}
          </button>
        </form>
      )}
      {!settings.enabled && <p className="text-xs text-muted">{tr('Order taking is off. Turn it on from the Orders page.')}</p>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    </section>
  );
}
