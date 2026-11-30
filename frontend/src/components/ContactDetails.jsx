import { LuTrash2, LuX } from 'react-icons/lu';
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

const RELATIONSHIPS = [
  { value: '', label: tr('Not set') },
  { value: 'family', label: tr('Family — warm and respectful') },
  { value: 'friend', label: tr('Friend — casual and short') },
  { value: 'work', label: tr('Work — polite and brief') },
  { value: 'stranger', label: tr('Don’t know them — careful') }
];

const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2.5 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

// How the assistant should treat one contact, and what it remembers about them.
export default function ContactDetails({ contactId, name, onClose }) {
  const [relationship, setRelationship] = useState('');
  const [note, setNote] = useState('');
  const [facts, setFacts] = useState([]);
  const [status, setStatus] = useState('Loading…');
  const url = `/contacts/${encodeURIComponent(contactId)}`;

  useEffect(() => {
    api
      .get(`${url}/profile`)
      .then(({ data }) => {
        setRelationship(data.contact.relationship || '');
        setNote(data.contact.note || '');
        setFacts(data.facts);
        setStatus('');
      })
      .catch(() => setStatus(tr('Could not load this contact.')));
  }, [url]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async (e) => {
    e.preventDefault();
    try {
      await api.patch(url, { relationship, note });
      setStatus('Saved');
    } catch (err) {
      setStatus(tr(err.response?.data?.error || 'Could not save.'));
    }
  };

  const forget = async (factId) => {
    try {
      await api.delete(`${url}/memory/${factId}`);
      setFacts((list) => list.filter((f) => f.id !== factId));
    } catch {
      setStatus(tr('Could not delete that note.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr('Details for {name}', { name })}
        className="card max-h-[85dvh] w-full max-w-md overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="section-title break-all">{name}</h2>
          <button type="button" onClick={onClose} aria-label={tr('Close')} className="rounded-lg p-1 text-muted hover:text-ink">
            <LuX className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={save} className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">{tr('Who is this?')}</span>
            <select value={relationship} onChange={(e) => setRelationship(e.target.value)} className={FIELD}>
              {RELATIONSHIPS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">{tr('How to talk to them')}</span>
            <textarea
              value={note}
              maxLength={300}
              rows={3}
              placeholder={tr('e.g. My elder brother. Say “apni”. Reply in Bangla.')}
              onChange={(e) => setNote(e.target.value)}
              className={`${FIELD} resize-y`}
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <span role="status" className="text-xs text-muted">
              {status}
            </span>
            <button type="submit" className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-white hover:bg-accent-hover">
              {tr('Save')}
            </button>
          </div>
        </form>

        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-bold text-ink">{tr('What the assistant remembers')}</h3>
          {facts.length === 0 ? (
            <p className="mt-2 text-xs text-muted">
              {tr('Nothing yet. Notes are made only when “Remember things about contacts” is on in Settings.')}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {facts.map((f) => (
                <li key={f.id} className="flex items-start justify-between gap-3 py-2 text-sm text-ink">
                  <span>{f.fact}</span>
                  <button
                    type="button"
                    onClick={() => forget(f.id)}
                    aria-label={`Forget: ${f.fact}`}
                    className="shrink-0 rounded-lg p-1 text-muted hover:text-red-600"
                  >
                    <LuTrash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
