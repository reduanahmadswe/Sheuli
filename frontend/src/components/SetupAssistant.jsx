// A chat that turns what the owner says into Knowledge Base text.
import { useEffect, useRef, useState } from 'react';
import { LuCheck, LuPlus } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';

export default function SetupAssistant({ sections, onAdded }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const label = (id) => sections.find((s) => s.id === id)?.label || id;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  const send = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    const next = [...messages, { from: 'you', text: message }];
    setMessages(next);
    setText('');
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post('/knowledge/setup', { messages: next.map(({ from, text: t }) => ({ from, text: t })) }, { timeout: 60000 });
      setMessages([...next, { from: 'assistant', text: data.reply, updates: data.updates }]);
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not get a reply.'));
      setMessages(messages);
      setText(message);
    } finally {
      setBusy(false);
    }
  };

  const add = async (index, n) => {
    const update = messages[index].updates[n];
    setAdding(true);
    setError('');
    try {
      const { data } = await api.post(`/knowledge/${update.section}/add`, { text: update.add });
      onAdded(data, update.section, update.add);
      setMessages((list) => list.map((m, i) => (i === index ? { ...m, updates: m.updates.map((u, k) => (k === n ? { ...u, done: true } : u)) } : m)));
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not save.'));
    } finally {
      setAdding(false);
    }
  };

  return (
    <section className="card space-y-3 p-4 sm:p-6">
      <div>
        <h2 className="section-title">{tr('Setup Assistant')}</h2>
        <p className="mt-1.5 text-sm text-muted">{tr('Tell it about your business in your own words. It suggests text for your Knowledge Base; nothing is saved until you press Add.')}</p>
      </div>
      <div ref={listRef} className="max-h-96 min-h-40 space-y-3 overflow-y-auto rounded-2xl bg-soft p-3" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-muted">{tr('Start with what you sell, how you deliver and how people can reach you.')}</p>}
        {messages.map((m, i) => (
          <div key={i} className={`space-y-2 ${m.from === 'you' ? 'flex justify-end' : ''}`}>
            {m.text && <p className={`w-fit max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3 py-2 text-sm ${m.from === 'you' ? 'bg-accent text-white' : 'bg-card text-ink'}`}>{m.text}</p>}
            {m.updates?.map((u, n) => (
              <div key={n} className="max-w-[85%] rounded-xl border border-line bg-card p-3">
                <p className="text-xs font-semibold text-muted">{tr('Add to')}{' '}{label(u.section)}</p>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-ink">{u.add}</p>
                <button type="button" disabled={u.done || adding} onClick={() => add(i, n)} className="btn-secondary mt-2 flex items-center gap-1.5 px-3 disabled:opacity-60">
                  {u.done ? <LuCheck className="h-4 w-4" aria-hidden="true" /> : <LuPlus className="h-4 w-4" aria-hidden="true" />}
                  {u.done ? tr('Added') : tr('Add')}
                </button>
              </div>
            ))}
          </div>
        ))}
        {busy && <p className="animate-pulse text-xs text-muted">{tr('Writing…')}</p>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <form onSubmit={send} className="flex gap-2">
        <input className="input" maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('Type a message…')} aria-label={tr('Message to the Setup Assistant')} />
        <button type="submit" disabled={busy || !text.trim()} className="shrink-0 rounded-[10px] bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50">
          {tr('Send')}
        </button>
      </form>
      <p className="text-xs text-muted">{tr('Each message uses a little credit.')}</p>
    </section>
  );
}
