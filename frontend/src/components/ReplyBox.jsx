import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

const FIELD =
  'w-full resize-none rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

// Under a conversation: the draft waiting for approval, if any, and a box to
// write to this contact yourself. Mounted fresh for each contact.
export default function ReplyBox({ contactId, draft }) {
  const [draftText, setDraftText] = useState(draft?.reply || '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setDraftText(draft?.reply || '');
  }, [draft?.id, draft?.reply]);

  const run = async (request) => {
    setBusy(true);
    setError('');
    try {
      await request();
      return true;
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not send.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const write = async (e) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    if (await run(() => api.post(`/chats/${encodeURIComponent(contactId)}/send`, { text }))) setText('');
  };

  return (
    <div className="space-y-2 border-t border-line p-3">
      {draft && (
        <div className="rounded-2xl border border-accent/50 bg-accent/10 p-3">
          <p className="text-xs font-bold text-accent-strong">{tr('Draft reply — not sent yet')}</p>
          <textarea
            value={draftText}
            maxLength={2000}
            rows={3}
            aria-label={tr('Draft reply')}
            onChange={(e) => setDraftText(e.target.value)}
            className={`${FIELD} mt-2 bg-card`}
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => api.delete(`/drafts/${draft.id}`))}
              className="rounded-full border border-line bg-card px-4 py-1.5 text-xs font-bold text-ink disabled:opacity-50"
            >
              {tr('Discard')}
            </button>
            <button
              type="button"
              disabled={busy || !draftText.trim()}
              onClick={() => run(() => api.post(`/drafts/${draft.id}/send`, { text: draftText }))}
              className="rounded-full bg-accent px-4 py-1.5 text-xs font-bold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {tr('Send draft')}
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-red-700 dark:text-red-300">{error}</p>}

      <form onSubmit={write} className="flex items-end gap-2">
        <textarea
          value={text}
          maxLength={2000}
          rows={1}
          aria-label={tr('Write a message')}
          placeholder={tr('Write as yourself…')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) write(e);
          }}
          className={FIELD}
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {tr('Send')}
        </button>
      </form>
    </div>
  );
}
