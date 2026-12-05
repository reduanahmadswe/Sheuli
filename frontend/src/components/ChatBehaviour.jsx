// Welcome message, the line sent while the owner is asked, and how long to
// wait for more messages before answering.
import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n.js';

export default function ChatBehaviour({ settings, onSave }) {
  const pick = () => ({
    welcomeMessage: settings.welcomeMessage || '',
    holdingMessage: settings.holdingMessage || '',
    mergeWindowSeconds: settings.mergeWindowSeconds || 0
  });
  const [draft, setDraft] = useState(pick);
  useEffect(() => setDraft(pick()), [settings.welcomeMessage, settings.holdingMessage, settings.mergeWindowSeconds]);
  const bind = (key) => ({ value: draft[key], onChange: (e) => setDraft({ ...draft, [key]: e.target.value }) });

  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title">{tr('Messages and timing')}</h2>
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...draft, mergeWindowSeconds: Number(draft.mergeWindowSeconds) });
        }}
      >
        <label className="block">
          <span className="label">{tr('Welcome message')}</span>
          <textarea className="input" rows={3} maxLength={1000} {...bind('welcomeMessage')} />
          <span className="mt-1 block text-xs text-muted">{tr('Sent once, the first time someone new messages you, before the answer. Leave empty for none.')}</span>
        </label>
        <label className="block">
          <span className="label">{tr('Holding message')}</span>
          <textarea className="input" rows={2} maxLength={280} placeholder={tr('Thanks for your message! We’ll get back to you shortly.')} {...bind('holdingMessage')} />
          <span className="mt-1 block text-xs text-muted">{tr('Sent instead of the assistant’s own words when it has to ask you. Leave empty to keep its words.')}</span>
        </label>
        <label className="block max-w-xs">
          <span className="label">{tr('Wait before replying')}</span>
          <select className="input" {...bind('mergeWindowSeconds')}>
            <option value={0}>{tr('Automatic')}</option>
            {[2, 4, 6, 8, 10, 15].map((s) => (
              <option key={s} value={s}>{tr('{n} seconds', { n: s })}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">{tr('Messages sent close together get one answer.')}</span>
        </label>
        <button type="submit" className="btn-primary px-5">{tr('Save')}</button>
      </form>
    </section>
  );
}
