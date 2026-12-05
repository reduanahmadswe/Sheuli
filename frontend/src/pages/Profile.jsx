import { LuCheck, LuPlus, LuTrash2, LuSparkles, LuTriangleAlert } from 'react-icons/lu';
import { useEffect, useRef, useState } from 'react';
import api from '../lib/api.js';
import { useAssistantName } from '../lib/identity.js';
import { useAccount, formatUsd } from '../lib/account.js';
import TestChat from '../components/TestChat.jsx';
import { tr } from '../lib/i18n.js';

// Profile: who the owner is and how replies should sound. Everything here is
// added to the AI's instructions for every reply.

const RELIGIONS = [
  { value: 'islam', label: tr('Islam'), example: tr('Assalamu Alaikum! … / Alhamdulillah, bhalo achi') },
  { value: 'hindu', label: tr('Hindu'), example: tr('Namaskar! … / Bhalo achi, dhonnobad') },
  { value: 'christian', label: tr('Christian'), example: tr('Hello! … / I’m good, thanks') },
  { value: 'buddhist', label: tr('Buddhist'), example: tr('Hello! … / Bhalo achi, dhonnobad') },
  { value: 'other', label: tr('Other / none'), example: tr('Hi! … / I’m good, thanks') }
];

const EXAMPLE_RULES = [
  { trigger: tr('How are you?'), reply: tr('Alhamdulillah, good. You?') },
  { trigger: tr('Where are you?'), reply: tr('A little busy right now, will call you back soon.') }
];

const MAX_RULES = 30;
const FIELD = 'input';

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
  chat: tr('Replies'),
  image: tr('Image reading'),
  voice: tr('Voice notes'),
  tts: tr('Voice replies'),
  summary: tr('Daily summary'),
  memory: tr('Contact memory'),
  test: tr('Test chat')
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
      flash(tr('Password changed'));
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not change password'), true);
    }
  };

  if (!user) return null;
  const totals = {};
  for (const row of info?.usage || []) {
    totals[row.kind] = (totals[row.kind] || 0) + row.cost;
  }

  return (
    <Card title={tr('My account & credit')} hint={user.email}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold text-muted">{tr('Credit left')}</p>
          <p className={`mt-1 text-2xl font-semibold ${user.balance <= 0 ? 'text-red-600 dark:text-red-300' : 'text-brand'}`}>
            {formatUsd(user.balance)}
          </p>
        </div>
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold text-muted">{tr('Used')}</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{formatUsd(user.used)}</p>
        </div>
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs font-semibold text-muted">{tr('Total credit')}</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{formatUsd(user.credit)}</p>
        </div>
      </div>

      {Object.keys(totals).length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-ink">{tr('Last 30 days')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(totals).map(([kind, cost]) => (
              <span key={kind} className="rounded-full border border-line px-3 py-1 text-xs text-muted">
                {KIND_LABEL[kind] || kind}: <strong className="text-ink">{formatUsd(cost)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      <p className="mt-4 text-sm text-muted">{tr('Need more credit? Contact the admin to top up your account.')}</p>

      <form onSubmit={changePassword} className="mt-5 grid gap-2 border-t border-line pt-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        {user.hasPassword !== false && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">{tr('Current password')}</span>
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={FIELD} />
          </label>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">{tr('New password')}</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={FIELD} />
        </label>
        <button
          type="submit"
          disabled={(user.hasPassword !== false && !current) || next.length < 8}
          className="rounded-[10px] bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {tr('Change password')}
        </button>
      </form>
    </Card>
  );
}

export default function Profile() {
  const assistant = useAssistantName();
  const [settings, setSettings] = useState(null);
  const isBusiness = useAccount().user?.accountType === 'business';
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
      flash(tr(err.response?.data?.error || 'Could not save. Please try again.'), true);
      return false;
    }
  };

  const copyPersonal = async () => {
    if (!window.confirm(tr('Bring your personal account’s rules and information into the business? Customers may then be told what is written there.'))) return;
    try {
      const { data } = await api.post('/settings/copy-personal');
      setSettings(data.settings);
      setRules(data.settings.customRules || []);
      setSamples((data.settings.styleSamples || []).join('\n'));
      setKnowledge(data.settings.knowledge || '');
      setInstructions(String(data.settings.customInstructions ?? ''));
      flash(data.copied ? 'Saved' : tr('There was nothing to bring over.'));
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save. Please try again.'), true);
    }
  };

  if (!settings) {
    return <p className="animate-pulse text-muted">{tr('Loading profile…')}</p>;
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
        <h1 className="page-title">{tr('My assistant')}</h1>
        <p className="page-lede">
          {tr('Tell {assistant} who you are and how you like to talk. These rules are used in every reply, so the answers sound like you — friendly, warm and human.', { assistant })}
        </p>
      </div>

      {isBusiness && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="max-w-xl text-sm text-muted">
            {tr('Your business has its own rules and information. Nothing from your personal account is sent to customers.')}
          </p>
          <button type="button" onClick={copyPersonal} className="btn-secondary px-4">{tr('Bring over my personal settings')}</button>
        </div>
      )}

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
        title={tr('Religion & greeting')}
        hint={tr('Sets how replies greet people. With Islam, the first reply starts with Salam and “how are you” is answered with Alhamdulillah.')}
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
                  selected ? 'border-saffron bg-saffron/10' : 'border-line bg-card hover:border-saffron/50'
                }`}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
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
        title={tr('My answers')}
        hint={tr('Your own replies for common messages. When someone sends something like the message on the left, the reply follows your answer (in their language).')}
      >
        <div className="space-y-3">
          {rules.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
              {tr('No answers yet. Add one, or start from an example:')}
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLE_RULES.map((ex) => (
                  <button
                    key={ex.trigger}
                    type="button"
                    onClick={() => addRule(ex)}
                    className="flex items-center gap-1.5 rounded-[10px] border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink hover:border-saffron/50"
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
                <span className="mb-1 block text-xs font-semibold text-muted">{tr('When someone says')}</span>
                <input
                  value={rule.trigger}
                  maxLength={200}
                  placeholder={tr('How are you?')}
                  onChange={(e) => updateRule(index, 'trigger', e.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">{tr('Answer with')}</span>
                <input
                  value={rule.reply}
                  maxLength={500}
                  placeholder={tr('Alhamdulillah, good. You?')}
                  onChange={(e) => updateRule(index, 'reply', e.target.value)}
                  className={FIELD}
                />
              </label>
              <button
                type="button"
                onClick={() => removeRule(index)}
                aria-label={tr('Remove this answer')}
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
              className="flex items-center gap-1.5 rounded-[10px] border border-line px-4 py-2 text-sm font-semibold text-ink transition hover:border-saffron/50 disabled:opacity-50"
            >
              <LuPlus className="h-4 w-4" />{' '}{tr('Add answer')}
            </button>
            <button
              type="button"
              disabled={!rulesChanged}
              onClick={() => save({ customRules: cleanedRules })}
              className="rounded-[10px] bg-accent px-5 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
            >
              {tr('Save answers')}
            </button>
          </div>
        </div>
      </Card>

      <Card
        title={tr('Information to share')}
        hint={tr('Prices, address, opening hours, common questions. The assistant answers from this and does not guess what is missing. Anyone who messages you may be told what you write here.')}
      >
        <textarea
          value={knowledge}
          maxLength={MAX_KNOWLEDGE}
          rows={6}
          aria-label={tr('Information to share')}
          placeholder={tr('Website design: from 8,000 taka\nOffice: Mirpur 10, open 10am–6pm, Friday closed')}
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
            className="rounded-[10px] bg-accent px-5 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
          >
            {tr('Save information')}
          </button>
        </div>
      </Card>

      <Card
        title={tr('My writing style')}
        hint={tr('Paste a few messages the way you really write them, one per line. Replies copy your tone and words. They are used in every chat, so leave out anything private.')}
      >
        <textarea
          value={samples}
          aria-label={tr('My writing style')}
          rows={6}
          placeholder={'ha bhai, ektu pore janacchi\naccha thik ache, kal dekha hobe inshaAllah'}
          onChange={(e) => setSamples(e.target.value)}
          className={`${FIELD} resize-y`}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">
            {Math.min(sampleList.length, MAX_SAMPLES)}/{MAX_SAMPLES}{' '}{tr('messages')}
            {sampleList.length > MAX_SAMPLES && tr(' (only the first 20 are saved)')}
          </span>
          <button
            type="button"
            disabled={!samplesChanged}
            onClick={() => save({ styleSamples: sampleList })}
            className="rounded-[10px] bg-accent px-5 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
          >
            {tr('Save style')}
          </button>
        </div>
      </Card>

      <Card
        title={tr('Extra instructions')}
        hint={tr('Anything else replies should know or follow, in your own words. For example: “I\'m a student, usually in class 9am–2pm. Reply in short Banglish.”')}
      >
        <textarea
          value={instructions}
          aria-label={tr('Extra instructions')}
          maxLength={1500}
          rows={5}
          placeholder={tr('Write your own rules here…')}
          onChange={(e) => setInstructions(e.target.value)}
          className={`${FIELD} resize-y`}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">{instructions.length}/1500</span>
          <button
            type="button"
            disabled={!instructionsChanged}
            onClick={() => save({ customInstructions: instructions })}
            className="rounded-[10px] bg-accent px-5 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
          >
            {tr('Save instructions')}
          </button>
        </div>
      </Card>

      <Card title={tr('Test your assistant')} hint={tr('See how it would answer, without sending anything to WhatsApp.')}>
        <TestChat />
      </Card>
    </div>
  );
}
