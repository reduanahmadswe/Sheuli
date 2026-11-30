import { LuCheck, LuPlus, LuTrash2, LuSparkles, LuTriangleAlert } from 'react-icons/lu';
import { useEffect, useRef, useState } from 'react';
import api from '../lib/api.js';
import { useAssistantName } from '../lib/identity.js';
import { useAccount, formatUsd } from '../lib/account.js';
import TestChat from '../components/TestChat.jsx';

// Profile: who the owner is and how replies should sound. Everything here is
// added to the AI's instructions for every reply.

const RELIGIONS = [
  { value: 'islam', label: 'Islam', example: 'Assalamu Alaikum! … / Alhamdulillah, bhalo achi' },
  { value: 'hindu', label: 'Hindu', example: 'Namaskar! … / Bhalo achi, dhonnobad' },
  { value: 'christian', label: 'Christian', example: 'Hello! … / I’m good, thanks' },
  { value: 'buddhist', label: 'Buddhist', example: 'Hello! … / Bhalo achi, dhonnobad' },
  { value: 'other', label: 'Other / none', example: 'Hi! … / I’m good, thanks' }
];

const EXAMPLE_RULES = [
  { trigger: 'How are you?', reply: 'Alhamdulillah, good. You?' },
  { trigger: 'Where are you?', reply: 'A little busy right now, will call you back soon.' }
];

const MAX_RULES = 30;
const FIELD =
  'w-full rounded-xl border border-line bg-soft px-3 py-2.5 text-sm text-ink outline-none ring-accent/50 focus:ring-2';

function Card({ title, hint, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title">{title}</h2>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const sameRules = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const KIND_LABEL = {
  chat: 'Replies',
  image: 'Image reading',
  voice: 'Voice notes',
  tts: 'Voice replies',
  summary: 'Daily summary',
  memory: 'Contact memory',
  test: 'Test chat'
};
const MAX_KNOWLEDGE = 3000;
const MAX_SAMPLES = 20;

// Credit balance, recent usage and password change for the logged-in account.
function AccountCard({ flash }) {
  const { user } = useAccount();
  const [info, setInfo] = useState(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  useEffect(() => {
    api.get('/account').then(({ data }) => setInfo(data)).catch(() => {});
  }, [user?.balance]);

  const changePassword = async (e) => {
    e.preventDefault();
    try {
      await api.post('/account/password', { current, next });
      setCurrent('');
      setNext('');
      flash('Password changed');
    } catch (err) {
      flash(err.response?.data?.error || 'Could not change password', true);
    }
  };

  if (!user) return null;
  const totals = {};
  for (const row of info?.usage || []) {
    totals[row.kind] = (totals[row.kind] || 0) + row.cost;
  }

  return (
    <Card title="My account & credit" hint={user.email}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Credit left</p>
          <p className={`mt-1 text-2xl font-extrabold ${user.balance <= 0 ? 'text-red-600 dark:text-red-300' : 'text-brand'}`}>
            {formatUsd(user.balance)}
          </p>
        </div>
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Used</p>
          <p className="mt-1 text-2xl font-extrabold text-ink">{formatUsd(user.used)}</p>
        </div>
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Total credit</p>
          <p className="mt-1 text-2xl font-extrabold text-ink">{formatUsd(user.credit)}</p>
        </div>
      </div>

      {Object.keys(totals).length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-ink">Last 30 days</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(totals).map(([kind, cost]) => (
              <span key={kind} className="rounded-full border border-line px-3 py-1 text-xs text-muted">
                {KIND_LABEL[kind] || kind}: <strong className="text-ink">{formatUsd(cost)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      <p className="mt-4 text-sm text-muted">Need more credit? Contact the admin to top up your account.</p>

      <form onSubmit={changePassword} className="mt-5 grid gap-2 border-t border-line pt-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">Current password</span>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={FIELD} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">New password</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={FIELD} />
        </label>
        <button
          type="submit"
          disabled={!current || next.length < 6}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          Change password
        </button>
      </form>
    </Card>
  );
}

export default function Profile() {
  const assistant = useAssistantName();
  const [settings, setSettings] = useState(null);
  const [rules, setRules] = useState([]);
  const [instructions, setInstructions] = useState('');
  const [samples, setSamples] = useState('');
  const [knowledge, setKnowledge] = useState('');
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef(null);

  useEffect(() => {
    api.get('/settings').then(({ data }) => {
      setSettings(data);
      setRules(data.customRules || []);
      setSamples((data.styleSamples || []).join('\n'));
      setKnowledge(data.knowledge || '');
      setInstructions(typeof data.customInstructions === 'string' ? data.customInstructions : String(data.customInstructions ?? ''));
    });
    return () => clearTimeout(noticeTimer.current);
  }, []);

  const flash = (text, error = false) => {
    clearTimeout(noticeTimer.current);
    setNotice({ text, error });
    noticeTimer.current = setTimeout(() => setNotice(null), 2500);
  };

  const save = async (changes) => {
    try {
      const { data } = await api.put('/settings', changes);
      setSettings(data);
      if (changes.customRules) setRules(data.customRules || []);
      if (changes.styleSamples) setSamples((data.styleSamples || []).join('\n'));
      if (changes.knowledge !== undefined) setKnowledge(data.knowledge || '');
      flash('Saved');
      return true;
    } catch (err) {
      flash(err.response?.data?.error || 'Could not save. Please try again.', true);
      return false;
    }
  };

  if (!settings) {
    return <p className="animate-pulse text-muted">Loading profile…</p>;
  }

  const savedRules = settings.customRules || [];
  const cleanedRules = rules.filter((r) => r.trigger.trim() && r.reply.trim());
  const rulesChanged = !sameRules(
    cleanedRules.map((r) => ({ trigger: r.trigger.trim(), reply: r.reply.trim() })),
    savedRules
  ) || rules.length !== savedRules.length;
  const savedInstructions = String(settings.customInstructions ?? '');
  const instructionsChanged = instructions.trim() !== savedInstructions.trim();

  const sampleList = samples.split('\n').map((line) => line.trim()).filter(Boolean);
  const samplesChanged = sampleList.join('\n') !== (settings.styleSamples || []).join('\n');

  const updateRule = (index, key, value) =>
    setRules((list) => list.map((r, i) => (i === index ? { ...r, [key]: value } : r)));
  const addRule = (rule = { trigger: '', reply: '' }) =>
    setRules((list) => (list.length >= MAX_RULES ? list : [...list, rule]));
  const removeRule = (index) => setRules((list) => list.filter((_, i) => i !== index));

  return (
    <div className="space-y-5">
      <div className="hero p-5 sm:p-7">
        <h1 className="page-title">Profile</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Tell {assistant} who you are and how you like to talk. These rules are used in every reply, so the
          answers sound like you — friendly, warm and human.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-card md:bottom-8 ${
            notice.error ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {notice.error ? <LuTriangleAlert className="h-4 w-4" /> : <LuCheck className="h-4 w-4" />}
          {notice.text}
        </div>
      )}

      <AccountCard flash={flash} />

      <Card
        title="Religion & greeting"
        hint="Sets how replies greet people. With Islam, the first reply starts with Salam and “how are you” is answered with Alhamdulillah."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {RELIGIONS.map((r) => {
            const selected = settings.religion === r.value;
            return (
              <button
                key={r.value}
                type="button"
                aria-pressed={selected}
                onClick={() => !selected && save({ religion: r.value })}
                className={`rounded-2xl border p-4 text-left transition ${
                  selected ? 'border-accent bg-accent/10' : 'border-line bg-card hover:border-accent/50'
                }`}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
                  {r.label}
                  {selected && <LuCheck className="h-4 w-4 text-accent-strong" aria-hidden="true" />}
                </span>
                <span className="mt-1 block text-xs text-muted">{r.example}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card
        title="My answers"
        hint="Your own replies for common messages. When someone sends something like the message on the left, the reply follows your answer (in their language)."
      >
        <div className="space-y-3">
          {rules.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
              No answers yet. Add one, or start from an example:
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLE_RULES.map((ex) => (
                  <button
                    key={ex.trigger}
                    type="button"
                    onClick={() => addRule(ex)}
                    className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent/50"
                  >
                    <LuSparkles className="h-3.5 w-3.5 text-accent-strong" aria-hidden="true" />
                    “{ex.trigger}” → “{ex.reply}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {rules.map((rule, index) => (
            <div key={index} className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-center">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">When someone says</span>
                <input
                  value={rule.trigger}
                  maxLength={200}
                  placeholder="How are you?"
                  onChange={(e) => updateRule(index, 'trigger', e.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Answer with</span>
                <input
                  value={rule.reply}
                  maxLength={500}
                  placeholder="Alhamdulillah, good. You?"
                  onChange={(e) => updateRule(index, 'reply', e.target.value)}
                  className={FIELD}
                />
              </label>
              <button
                type="button"
                onClick={() => removeRule(index)}
                aria-label="Remove this answer"
                className="flex h-10 w-10 items-center justify-center self-end rounded-xl text-muted transition hover:bg-red-500/10 hover:text-red-600"
              >
                <LuTrash2 className="h-4 w-4" />
              </button>
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => addRule()}
              disabled={rules.length >= MAX_RULES}
              className="flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink transition hover:border-accent/50 disabled:opacity-50"
            >
              <LuPlus className="h-4 w-4" /> Add answer
            </button>
            <button
              type="button"
              disabled={!rulesChanged}
              onClick={() => save({ customRules: cleanedRules })}
              className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover disabled:opacity-50"
            >
              Save answers
            </button>
          </div>
        </div>
      </Card>

      <Card
        title="Information to share"
        hint="Prices, address, opening hours, common questions. The assistant answers from this and does not guess what is missing. Anyone who messages you may be told what you write here."
      >
        <textarea
          value={knowledge}
          maxLength={MAX_KNOWLEDGE}
          rows={6}
          aria-label="Information to share"
          placeholder={'Website design: from 8,000 taka\nOffice: Mirpur 10, open 10am\u20136pm, Friday closed'}
          onChange={(e) => setKnowledge(e.target.value)}
          className={`${FIELD} resize-y`}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">
            {knowledge.length}/{MAX_KNOWLEDGE}
          </span>
          <button
            type="button"
            disabled={knowledge.trim() === (settings.knowledge || '')}
            onClick={() => save({ knowledge })}
            className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover disabled:opacity-50"
          >
            Save information
          </button>
        </div>
      </Card>

      <Card
        title="My writing style"
        hint="Paste a few messages the way you really write them, one per line. Replies copy your tone and words. They are used in every chat, so leave out anything private."
      >
        <textarea
          value={samples}
          rows={6}
          placeholder={'ha bhai, ektu pore janacchi\naccha thik ache, kal dekha hobe inshaAllah'}
          onChange={(e) => setSamples(e.target.value)}
          className={`${FIELD} resize-y`}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">
            {Math.min(sampleList.length, MAX_SAMPLES)}/{MAX_SAMPLES} messages
            {sampleList.length > MAX_SAMPLES && ' (only the first 20 are saved)'}
          </span>
          <button
            type="button"
            disabled={!samplesChanged}
            onClick={() => save({ styleSamples: sampleList })}
            className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover disabled:opacity-50"
          >
            Save style
          </button>
        </div>
      </Card>

      <Card
        title="Extra instructions"
        hint="Anything else replies should know or follow, in your own words. For example: “I'm a student, usually in class 9am–2pm. Reply in short Banglish.”"
      >
        <textarea
          value={instructions}
          maxLength={1500}
          rows={5}
          placeholder="Write your own rules here…"
          onChange={(e) => setInstructions(e.target.value)}
          className={`${FIELD} resize-y`}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">{instructions.length}/1500</span>
          <button
            type="button"
            disabled={!instructionsChanged}
            onClick={() => save({ customInstructions: instructions })}
            className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover disabled:opacity-50"
          >
            Save instructions
          </button>
        </div>
      </Card>

      <Card title="Test your assistant" hint="See how it would answer, without sending anything to WhatsApp.">
        <TestChat />
      </Card>
    </div>
  );
}
