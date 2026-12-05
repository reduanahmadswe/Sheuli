// Broadcast page: answering and hiding comments on Facebook and Instagram.
import { useCallback, useEffect, useState } from 'react';
import { LuCheck } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr, dateLocale } from '../lib/i18n.js';

const ACTION = { replied: tr('Answered'), hidden: tr('Hidden'), skipped: tr('No answer needed'), failed: tr('Failed') };
const asDate = (value) => new Date(`${value.replace(' ', 'T')}Z`).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' });

export default function CommentReplies() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: next } = await api.get('/comments');
      setData(next);
      setForm({ ...next.settings, blockedWords: next.settings.blockedWords.join(', ') });
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Something went wrong. Try again.'), error: true });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = async (e) => {
    e.preventDefault();
    setNotice(null);
    try {
      await api.put('/comments/settings', form);
      setNotice({ text: tr('Saved!') });
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Could not save.'), error: true });
    }
  };
  const status = notice && (
    <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
      {notice.text}
    </p>
  );

  if (!data || !form) return status || <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const check = (key, label) => (
    <label className="flex items-center gap-2 text-sm font-semibold text-ink">
      <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={form[key]} onChange={(e) => set(key, e.target.checked)} />
      {label}
    </label>
  );

  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr('Comments')}</h1>
      <p className="text-sm text-muted">{tr('Answer comments on your Facebook posts and Instagram, and hide the unwanted ones. Hidden comments are not deleted.')}</p>
      {status}
      {!data.connected && <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-sm text-ink">{tr('Connect your Facebook Page first, from Settings.')}</p>}
      {data.approvalMode && <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-sm text-ink">{tr('Approval mode is on, so comments are not answered.')}</p>}
      <p className="text-xs text-muted">{tr('Meta must first approve comment permissions for this app. After that, connect your Page again.')}</p>
      <form onSubmit={save} className="card space-y-4 p-4 sm:p-6">
        {check('replyEnabled', tr('Answer new comments'))}
        <label className="block max-w-80">
          <span className="label">{tr('Where to answer')}</span>
          <select className="input" value={form.mode} onChange={(e) => set('mode', e.target.value)}>
            <option value="public">{tr('Under the comment')}</option>
            <option value="private">{tr('In their inbox')}</option>
            <option value="both">{tr('In their inbox, with a short note under the comment')}</option>
          </select>
        </label>
        {form.mode === 'both' && (
          <label className="block">
            <span className="label">{tr('Note under the comment')}</span>
            <input className="input" maxLength={200} value={form.publicNote} onChange={(e) => set('publicNote', e.target.value)} />
          </label>
        )}
        <label className="block max-w-52">
          <span className="label">{tr('At most this many a day')}</span>
          <input type="number" className="input" min={1} max={500} value={form.dailyLimit} onChange={(e) => set('dailyLimit', e.target.value === '' ? '' : Number(e.target.value))} required />
        </label>
        <label className="block">
          <span className="label">{tr('Anything the answers should follow (optional)')}</span>
          <textarea className="input resize-y" rows={2} maxLength={500} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
        </label>
        {check('hideLinks', tr('Hide comments that contain links'))}
        <label className="block">
          <span className="label">{tr('Hide comments with these words (separate with commas)')}</span>
          <textarea className="input resize-y" rows={2} value={form.blockedWords} onChange={(e) => set('blockedWords', e.target.value)} />
        </label>
        <button type="submit" className="btn-primary flex items-center gap-2 px-6">
          <LuCheck className="h-4 w-4" aria-hidden="true" />
          {tr('Save')}
        </button>
      </form>
      <section className="card p-4 sm:p-6">
        <h2 className="section-title">{tr('Recent comments')}</h2>
        {data.comments.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('None yet.')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {data.comments.map((c) => (
              <li key={c.id} className="py-3">
                <p className="text-sm font-semibold text-ink">{c.senderName || tr('Someone')} · {c.platform === 'instagram' ? 'Instagram' : 'Facebook'}</p>
                <p className="break-words text-sm text-muted">{c.text}</p>
                {c.reply && <p className="mt-1 break-words text-sm text-ink">{c.reply}</p>}
                <p className="mt-1 text-xs text-muted">{asDate(c.createdAt)} · {ACTION[c.action] || c.action}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
