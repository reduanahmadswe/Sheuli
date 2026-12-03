import { LuCheck } from 'react-icons/lu';
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import PhoneApp from '../components/PhoneApp.jsx';
import BusinessForm from '../components/BusinessForm.jsx';
import { useAccount } from '../lib/account.js';
import { setAssistantName } from '../lib/identity.js';
import { tr } from '../lib/i18n.js';

const FIELD = 'input';
const PRIMARY = 'btn-primary px-6';

const GREETINGS = [
  { value: 'islam', label: tr('Islam'), example: tr('Assalamu Alaikum') },
  { value: 'hindu', label: tr('Hindu'), example: tr('Namaskar') },
  { value: 'christian', label: tr('Christian'), example: tr('Hello') },
  { value: 'buddhist', label: tr('Buddhist'), example: tr('Hello') },
  { value: 'other', label: tr('Other / none'), example: tr('Hi') }
];

const STEPS = {
  names: tr('Your names'),
  business: tr('Your business'),
  greeting: tr('How to greet'),
  link: tr('Link WhatsApp'),
  ready: tr('Ready')
};

// WhatsApp's QR code, until the account is linked.
function LinkStep({ onLinked }) {
  const [status, setStatus] = useState('');
  const [qr, setQr] = useState('');
  const linked = status === 'ready' || status === 'connected';

  useEffect(() => {
    let stopped = false;
    const check = () =>
      api
        .get('/status')
        .then(({ data }) => {
          if (stopped) return;
          setStatus(data.connection);
          setQr(data.qr || '');
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    onLinked(linked);
  }, [linked, onLinked]);

  if (linked) {
    return (
      <p className="flex items-center justify-center gap-2 py-8 text-lg font-semibold text-ink">
        <LuCheck className="h-6 w-6 text-emerald-600" aria-hidden="true" />{' '}{tr('WhatsApp is linked')}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <ol className="list-inside list-decimal text-left text-sm text-muted">
        <li>{tr('Open WhatsApp on your phone.')}</li>
        <li>{tr('Go to Settings → Linked devices → Link a device.')}</li>
        <li>{tr('Point the camera at this code.')}</li>
      </ol>
      {qr ? (
        <div className="rounded-2xl bg-white p-3">
          <img src={qr} alt={tr('Scan this QR code with WhatsApp')} width={208} height={208} className="h-52 w-52 max-w-full" />
        </div>
      ) : (
        <p className="animate-pulse py-10 text-sm text-muted">{tr('Preparing the code… this can take a minute.')}</p>
      )}
    </div>
  );
}

// The first visit, one thing at a time.
export default function Setup({ settings, onDone }) {
  const [step, setStep] = useState(0);
  const { user } = useAccount();
  const steps = Object.keys(STEPS).filter((id) => id !== 'business' || user?.accountType === 'business');
  const current = steps[step];
  const [assistantName, setName] = useState(settings.assistantName || '');
  const [ownerName, setOwnerName] = useState(settings.ownerName || '');
  const [religion, setReligion] = useState(settings.religion || 'islam');
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (changes) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.put('/settings', changes);
      setAssistantName(data.assistantName);
      return true;
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not save. Please try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    if (current === 'names' && !(await save({ assistantName, ownerName }))) return;
    if (current === 'greeting' && !(await save({ religion }))) return;
    setStep(step + 1);
  };

  const finish = async (turnOn) => {
    if (await save({ onboardingDone: true, ...(turnOn && { autoReplyEnabled: true }) })) onDone();
  };

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted">
          {tr('Step {n} of {total}', { n: step + 1, total: steps.length })}
        </p>
        <button type="button" disabled={busy} onClick={() => finish(false)} className="text-sm font-semibold text-muted hover:text-ink">
          {tr('Skip setup')}
        </button>
      </div>
      <div className="flex gap-1.5" aria-hidden="true">
        {steps.map((id, i) => (
          <span key={id} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-line'}`} />
        ))}
      </div>

      <section className="card space-y-4 p-5 sm:p-6">
        <h1 className="page-title">{STEPS[current]}</h1>

        {current === 'names' && (
          <>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">{tr('What should your assistant call itself?')}</span>
              <input value={assistantName} maxLength={40} onChange={(e) => setName(e.target.value)} className={FIELD} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">{tr('What should it call you?')}</span>
              <input
                value={ownerName}
                maxLength={40}
                placeholder={tr('Your name')}
                onChange={(e) => setOwnerName(e.target.value)}
                className={FIELD}
              />
            </label>
          </>
        )}

        {current === 'business' && <BusinessForm submitLabel={tr('Save and continue')} onSaved={() => setStep(step + 1)} />}

        {current === 'greeting' && (
          <div className="grid gap-2 sm:grid-cols-2">
            {GREETINGS.map((g) => (
              <button
                key={g.value}
                type="button"
                aria-pressed={religion === g.value}
                onClick={() => setReligion(g.value)}
                className={`rounded-2xl border p-3 text-left ${
                  religion === g.value ? 'border-saffron bg-saffron/10' : 'border-line hover:border-saffron/50'
                }`}
              >
                <span className="block text-sm font-semibold text-ink">{g.label}</span>
                <span className="block text-xs text-muted">{g.example}</span>
              </button>
            ))}
          </div>
        )}

        {current === 'link' && <LinkStep onLinked={setLinked} />}

        {current === 'ready' && (
          <>
            <p className="text-sm text-muted">
              {tr('Turn replies on now, or later with the switch on Overview. While on, everyone who messages you can get a reply.')}
            </p>
            <PhoneApp />
          </>
        )}

        {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {step > 0 ? (
            <button type="button" onClick={() => setStep(step - 1)} className="text-sm font-semibold text-muted hover:text-ink">
              {tr('Back')}
            </button>
          ) : (
            <span />
          )}
          {current !== 'ready' ? (
            <button type="button" disabled={busy} onClick={next} className={PRIMARY}>
              {current === 'business' ? tr('Skip for now') : current === 'link' && !linked ? tr('Link later') : tr('Next')}
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => finish(false)}
                className="rounded-full border border-line px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
              >
                {tr('Not now')}
              </button>
              <button type="button" disabled={busy} onClick={() => finish(true)} className={PRIMARY}>
                {tr('Turn replies on')}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
