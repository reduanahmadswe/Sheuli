// For changes that should never happen on one tap: the person types a word.
import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n.js';

export default function ConfirmWord({ title, text, word, action = tr('OK'), onConfirm, onClose }) {
  const [typed, setTyped] = useState('');
  const ready = typed.trim().toLowerCase() === word;

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (e) => {
    e.preventDefault();
    if (ready) onConfirm();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-lift">
        <h2 id="confirm-title" className="break-words text-lg font-semibold text-ink">{title}</h2>
        <p className="mt-2 text-sm text-muted">{text}</p>
        <label className="label mt-4" htmlFor="confirm-word">{tr('Type {word} to continue', { word })}</label>
        <input id="confirm-word" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={word} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{tr('Cancel')}</button>
          <button type="submit" disabled={!ready} className="btn-primary px-6">{action}</button>
        </div>
      </form>
    </div>
  );
}
