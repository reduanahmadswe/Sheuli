import { useEffect, useRef, useState } from 'react';
import api from '../lib/api.js';
import { getDisplayName } from '../lib/formatContact.js';
import { tr } from '../lib/i18n.js';

const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2.5 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

// Try the assistant here: nothing is sent to WhatsApp.
export default function TestChat() {
  const [messages, setMessages] = useState([]); // { from: 'you' | 'assistant', text }
  const [text, setText] = useState('');
  const [contactId, setContactId] = useState('');
  const [contacts, setContacts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    api
      .get('/contacts')
      .then(({ data }) => setContacts(data.filter((c) => !c.is_group).slice(0, 50)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  const send = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    const history = messages;
    setMessages([...history, { from: 'you', text: message }]);
    setText('');
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post('/test-chat', { message, history, contactId });
      setMessages((list) => [...list, { from: 'assistant', text: data.reply }]);
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not get a reply.'));
      setMessages(history);
      setText(message);
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    setMessages([]);
    setError('');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          value={contactId}
          onChange={(e) => {
            setContactId(e.target.value);
            restart();
          }}
          aria-label={tr('Test as')}
          className={`${FIELD} sm:w-72`}
        >
          <option value="">{tr('As a new person')}</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {tr('As')}{' '}{getDisplayName(c.name, c.number, c.id)}
            </option>
          ))}
        </select>
        {messages.length > 0 && (
          <button type="button" onClick={restart} className="text-sm font-semibold text-muted hover:text-ink">
            {tr('Start again')}
          </button>
        )}
      </div>

      <div ref={listRef} className="max-h-72 min-h-24 space-y-2 overflow-y-auto rounded-2xl bg-soft p-3" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-muted">{tr('Write something a contact might send you.')}</p>}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.from === 'assistant' ? 'justify-end' : 'justify-start'}`}>
            <p
              className={`max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3 py-2 text-sm ${
                m.from === 'assistant' ? 'bg-accent text-white' : 'bg-card text-ink'
              }`}
            >
              {m.text}
            </p>
          </div>
        ))}
        {busy && <p className="animate-pulse text-right text-xs text-muted">{tr('Writing…')}</p>}
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <form onSubmit={send} className="flex gap-2">
        <input value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder={tr('Type a message…')} className={FIELD} />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="shrink-0 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {tr('Try')}
        </button>
      </form>
      <p className="text-xs text-muted">{tr('Each try uses a little credit. Save your changes above before testing them.')}</p>
    </div>
  );
}
