// Switching between Personal and Business changes the menu and how replies
// work, so it takes typing a word rather than one tap.
import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n.js';

const WORD = 'sure';

export default function ConfirmTypeChange({ to, onConfirm, onClose }) {
  const [text, setText] = useState('');
  const ready = text.trim().toLowerCase() === WORD;
  const business = to === 'business';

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
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="type-change-title" className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-lift">
        <h2 id="type-change-title" className="text-lg font-semibold text-ink">
          {business ? tr('Are you sure you want to switch to Business?') : tr('Are you sure you want to switch to Personal?')}
        </h2>
        <p className="mt-2 text-sm text-muted">
          {business
            ? tr('Replies will answer customers about your business. Orders, products and email appear in the menu.')
            : tr('Orders, products and email leave the menu and replies become personal. Your saved data is kept.')}
        </p>
        <label className="label mt-4" htmlFor="type-change-word">{tr('Type {word} to continue', { word: WORD })}</label>
        <input id="type-change-word" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={WORD} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{tr('Cancel')}</button>
          <button type="submit" disabled={!ready} className="btn-primary px-6">{tr('OK')}</button>
        </div>
      </form>
    </div>
  );
}
