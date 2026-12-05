// Welcome message, the line sent while the owner is asked, and how long to
// wait for more messages before answering.
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { shrinkPhoto } from '../lib/photo.js';
import { tr } from '../lib/i18n.js';
import { useAccount } from '../lib/account.js';

// One photo or voice clip that goes out right after the welcome message.
function WelcomeMedia({ name, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (request) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await request();
      onChange(data);
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not read the upload.'));
    } finally {
      setBusy(false);
    }
  };

  const upload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    run(async () =>
      api.post('/settings/welcome-media', file.type.startsWith('image/') ? await shrinkPhoto(file) : file, {
        headers: { 'Content-Type': 'application/octet-stream' },
        timeout: 60000
      })
    );
  };

  const src = `/api/settings/welcome-media?v=${name}`;
  return (
    <div>
      <p className="label">{tr('Welcome photo or voice')}</p>
      {name &&
        (/\.(jpg|png|webp)$/.test(name) ? (
          <img src={src} alt={tr('Welcome photo or voice')} className="mb-2 max-h-40 rounded-xl border border-line" />
        ) : (
          <audio src={src} controls className="mb-2 w-full max-w-sm" />
        ))}
      <div className="flex flex-wrap gap-2">
        <label className="btn-secondary cursor-pointer px-4">
          {busy ? tr('Uploading…') : name ? tr('Replace file') : tr('Choose a file')}
          <input type="file" accept="image/jpeg,image/png,image/webp,audio/ogg,audio/mpeg,audio/mp4,.ogg,.mp3,.m4a" className="sr-only" disabled={busy} onChange={upload} />
        </label>
        {name && (
          <button type="button" disabled={busy} onClick={() => run(() => api.delete('/settings/welcome-media'))} className="btn-secondary px-4">
            {tr('Remove')}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">{tr('A photo, or an MP3, M4A or OGG voice clip, up to 4 MB. Instagram gets the text only.')}</p>
      {error && <p className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}

export default function ChatBehaviour({ settings, onSave, onChange }) {
  const business = useAccount().user?.accountType === 'business';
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
      <div className="mt-4">
        <WelcomeMedia name={settings.welcomeMedia} onChange={onChange} />
      </div>
      {business && (
        <label className="mt-4 block max-w-md">
          <span className="label">{tr('Matching a customer’s photo to your products')}</span>
          <select className="input" value={settings.imageMatching} onChange={(e) => onSave({ imageMatching: e.target.value })}>
            <option value="strict">{tr('Strict: name a product only when sure')}</option>
            <option value="balanced">{tr('Balanced: name the most likely product')}</option>
            <option value="off">{tr('Off: only describe the photo')}</option>
          </select>
        </label>
      )}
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
