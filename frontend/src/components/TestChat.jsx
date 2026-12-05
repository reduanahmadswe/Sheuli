import { useEffect, useRef, useState } from 'react';
import { LuPlus, LuX } from 'react-icons/lu';
import api from '../lib/api.js';
import { useAccount } from '../lib/account.js';
import { getDisplayName } from '../lib/formatContact.js';
import { tr } from '../lib/i18n.js';

const FIELD = 'input';
const MAX_CHATS = 8;
const MAX_KEPT = 40;

const blank = () => ({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, contactId: '', messages: [] });

// Test chats stay in this browser only, apart for each account and type.
function load(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved) && saved.length && saved.every((c) => c.id && Array.isArray(c.messages))) return saved.slice(0, MAX_CHATS);
  } catch {
    /* nothing saved, or unreadable */
  }
  return [blank()];
}

// Try the assistant here: nothing is sent to WhatsApp.
export default function TestChat() {
  const { user } = useAccount();
  const key = `sheuli.testChats.${user?.id || 0}.${user?.accountType || 'personal'}`;
  const [chats, setChats] = useState(() => load(key));
  const [activeId, setActiveId] = useState(() => chats[0].id);
  const [text, setText] = useState('');
  const [contacts, setContacts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  const chat = chats.find((c) => c.id === activeId) || chats[0];
  const { messages, contactId } = chat;
  const patch = (id, change) => setChats((list) => list.map((c) => (c.id === id ? { ...c, ...change } : c)));

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(chats.map((c) => ({ ...c, messages: c.messages.slice(-MAX_KEPT) }))));
    } catch {
      /* private browsing: kept until the page closes */
    }
  }, [chats, key]);

  useEffect(() => {
    api
      .get('/contacts')
      .then(({ data }) => setContacts(data.filter((c) => !c.is_group).slice(0, 50)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, chat.id]);

  const send = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    const { id } = chat;
    const history = messages;
    patch(id, { messages: [...history, { from: 'you', text: message }] });
    setText('');
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post('/test-chat', { message, history: history.map(({ from, text: t }) => ({ from, text: t })), contactId });
      patch(id, { messages: [...history, { from: 'you', text: message }, { from: 'assistant', text: data.reply, photos: data.photos }] });
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not get a reply.'));
      patch(id, { messages: history });
      setText(message);
    } finally {
      setBusy(false);
    }
  };

  const open = (id) => {
    setActiveId(id);
    setError('');
  };
  const add = () => {
    const next = blank();
    setChats((list) => [...list, next]);
    open(next.id);
  };
  const remove = (id) => {
    const rest = chats.filter((c) => c.id !== id);
    const next = rest.length ? rest : [blank()];
    setChats(next);
    if (id === chat.id) open(next[next.length - 1].id);
  };
  const title = (c, i) => c.messages.find((m) => m.from === 'you')?.text.slice(0, 18) || tr('Chat {n}', { n: i + 1 });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {chats.map((c, i) => (
          <span key={c.id} className={`flex items-center rounded-lg text-sm font-semibold ${c.id === chat.id ? 'bg-accent text-white' : 'bg-soft text-muted'}`}>
            <button type="button" disabled={busy} aria-pressed={c.id === chat.id} onClick={() => open(c.id)} className="py-1.5 pl-3 pr-1">
              {title(c, i)}
            </button>
            <button type="button" disabled={busy} aria-label={tr('Delete this test chat')} onClick={() => remove(c.id)} className="py-1.5 pl-1 pr-2 opacity-70 hover:opacity-100">
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        {chats.length < MAX_CHATS && (
          <button type="button" disabled={busy} onClick={add} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold text-muted hover:text-ink">
            <LuPlus className="h-4 w-4" aria-hidden="true" />
            {tr('New chat')}
          </button>
        )}
      </div>

      <select
        value={contactId}
        disabled={busy}
        onChange={(e) => {
          patch(chat.id, { contactId: e.target.value, messages: [] });
          setError('');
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
              {m.photos?.map((p) => (
                <span key={p.file} className="mt-2 block">
                  <img src={`/api/catalog/images/${p.file}`} alt={p.caption} className="max-h-40 rounded-lg" />
                  <span className="mt-1 block text-xs">{p.caption}</span>
                </span>
              ))}
            </p>
          </div>
        ))}
        {busy && <p className="animate-pulse text-right text-xs text-muted">{tr('Writing…')}</p>}
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <form onSubmit={send} className="flex gap-2">
        <input value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder={tr('Type a message…')} aria-label={tr('Message to test')} className={FIELD} />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="shrink-0 rounded-[10px] bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {tr('Try')}
        </button>
      </form>
      <p className="text-xs text-muted">{tr('Each try uses a little credit. Save your changes above before testing them.')}</p>
    </div>
  );
}
