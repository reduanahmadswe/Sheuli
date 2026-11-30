import { LuBellRing, LuTrash2 } from 'react-icons/lu';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';

const when = (iso) =>
  new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Replies waiting for approval and upcoming reminders. Shows nothing when
// there is neither.
export default function Reminders() {
  const [reminders, setReminders] = useState([]);
  const [drafts, setDrafts] = useState([]);

  const load = useCallback(() => {
    api.get('/reminders').then(({ data }) => setReminders(data)).catch(() => {});
    api.get('/drafts').then(({ data }) => setDrafts(data)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const socket = getSocket();
    socket.on('reminders:updated', load);
    socket.on('drafts:updated', load);
    return () => {
      socket.off('reminders:updated', load);
      socket.off('drafts:updated', load);
    };
  }, [load]);

  const remove = async (id) => {
    try {
      await api.delete(`/reminders/${id}`);
    } finally {
      load();
    }
  };

  if (!reminders.length && !drafts.length) return null;

  return (
    <section className="space-y-3">
      {drafts.length > 0 && (
        <Link to="/messages" className="card flex items-center justify-between gap-3 border-accent/50 p-4">
          <span className="text-sm font-semibold text-ink">
            {drafts.length === 1 ? '1 reply is' : `${drafts.length} replies are`} waiting for your approval
          </span>
          <span className="text-sm font-bold text-accent-strong">Review</span>
        </Link>
      )}

      {reminders.length > 0 && (
        <div className="card p-4 sm:p-6">
          <h2 className="section-title">Reminders</h2>
          <ul className="mt-3 divide-y divide-line">
            {reminders.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 gap-3">
                  <LuBellRing className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{when(r.due_at)}</p>
                    <p className="break-words text-sm text-muted">
                      {r.contact_name ? `${r.contact_name}: ` : ''}
                      {r.text}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => remove(r.id)}
                  aria-label={`Delete reminder for ${when(r.due_at)}`}
                  className="shrink-0 rounded-lg p-1 text-muted hover:text-red-600"
                >
                  <LuTrash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
