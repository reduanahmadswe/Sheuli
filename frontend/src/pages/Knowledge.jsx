import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuLoader, LuSparkles } from 'react-icons/lu';
import api from '../lib/api.js';
import KycFields from '../components/KycFields.jsx';
import SetupAssistant from '../components/SetupAssistant.jsx';
import { useAccount } from '../lib/account.js';
import { tr } from '../lib/i18n.js';

const SECTIONS = [
  { id: 'persona', label: tr('AI Persona'), hint: tr('Define how your AI agent speaks and behaves. This is the first thing to set up.'), placeholder: tr('You are the AI sales and customer support assistant for My Business.\n\nCommunication rules:\n- Always be polite and professional\n- Reply in the customer\'s language') },
  { id: 'faq', label: tr('FAQ'), hint: tr('Common questions and answers. The AI will use these to answer customers.'), placeholder: tr('Q: What are your opening hours?\nA: We are open Saturday–Thursday, 10am–6pm.\n\nQ: Do you accept returns?\nA: Yes, within 7 days of purchase with receipt.') },
  { id: 'delivery', label: tr('Delivery'), hint: tr('Delivery charges, areas, and timelines.'), placeholder: tr('Inside Dhaka: ৳60, delivery in 1-2 days\nOutside Dhaka: ৳120, delivery in 3-5 days\nFree delivery on orders above ৳2000') },
  { id: 'return_refund', label: tr('Return & Refund'), hint: tr('Your return and refund policy.'), placeholder: tr('Returns accepted within 7 days.\nProduct must be unused and in original packaging.\nRefund processed within 3-5 business days.') },
  { id: 'about', label: tr('About'), hint: tr('About your business — what you do, your story.'), placeholder: tr('We are a leading provider of quality products in Bangladesh since 2015.') },
  { id: 'contact', label: tr('Contact'), hint: tr('Contact information customers can be given.'), placeholder: tr('Phone: 01700-000000\nEmail: info@mybusiness.com\nAddress: House 12, Road 3, Dhanmondi, Dhaka') }
];

const MAX_LENGTH = 5000;
const MAX_PERSONA = 3000;

export default function Knowledge() {
  const business = useAccount().user?.accountType === 'business';
  const [data, setData] = useState(null);
  const [active, setActive] = useState('persona');
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: kb } = await api.get('/knowledge');
      setData(kb);
      setDrafts(kb);
    } catch {
      setNotice({ text: tr('Could not load knowledge base.'), error: true });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    if ((drafts.persona || '').trim() && !window.confirm(tr('Replace the current persona text?'))) return;
    setSaving('generate');
    setNotice(null);
    try {
      const { data: result } = await api.post('/knowledge/persona/generate', {}, { timeout: 60000 });
      setDrafts((prev) => ({ ...prev, persona: result.persona }));
      setNotice({ text: tr('Check the text, edit anything you like, then save.') });
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Something went wrong. Try again.'), error: true });
    } finally {
      setSaving(null);
    }
  };

  // Text added by the Setup Assistant; unsaved typing in that section stays.
  const added = (kb, section, text) => {
    setDrafts((prev) => ({
      ...prev,
      [section]: (prev[section] || '') === (data[section] || '') ? kb[section] : `${prev[section]}\n\n${text}`
    }));
    setData(kb);
  };

  const save = async (section) => {
    setSaving(section);
    try {
      await api.put(`/knowledge/${section}`, { content: drafts[section] || '' });
      setData((prev) => ({ ...prev, [section]: drafts[section] || '' }));
      setNotice({ text: tr('Saved!') });
    } catch (err) {
      setNotice({ text: tr(err.response?.data?.error || 'Could not save.'), error: true });
    } finally {
      setSaving(null);
    }
  };

  if (!data) return <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  // A personal account has one box: how the AI speaks and behaves.
  const shown = business ? SECTIONS : SECTIONS.slice(0, 1);
  const sec = shown.find((s) => s.id === active) || shown[0];
  const draft = drafts[sec.id] || '';
  const changed = draft !== (data[sec.id] || '');
  const max = sec.id === 'persona' ? MAX_PERSONA : MAX_LENGTH;

  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr('Knowledge Base')}</h1>
      <p className="text-sm text-muted">{business ? tr('Add FAQs, policies, and business info to train your AI.') : tr('Tell your AI how to speak and behave.')}</p>

      {notice && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}>
          {notice.text}
        </p>
      )}

      {business && (
      <nav aria-label={tr('Knowledge sections')} className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setActive('setup')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${active === 'setup' ? 'bg-accent text-white' : 'bg-soft text-muted hover:bg-line hover:text-ink'}`}
        >
          <LuSparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {tr('Setup Assistant')}
        </button>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setActive(s.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
              active === s.id
                ? 'bg-accent text-white'
                : 'bg-soft text-muted hover:bg-line hover:text-ink'
            }`}
          >
            {s.label}
            {(drafts[s.id] || '').trim() ? <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" /> : null}
          </button>
        ))}
        {business && (
          <button
            type="button"
            onClick={() => setActive('kyc')}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${active === 'kyc' ? 'bg-accent text-white' : 'bg-soft text-muted hover:bg-line hover:text-ink'}`}
          >
            {tr('KYC Fields')}
          </button>
        )}
      </nav>
      )}

      {business && (
        <div hidden={active !== 'setup'}>
          <SetupAssistant sections={SECTIONS} onAdded={added} />
        </div>
      )}

      {business && active === 'setup' ? null : business && active === 'kyc' ? <KycFields /> : (
      <section className="card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">{sec.label}</h2>
          {sec.id === 'persona' && (
            <button type="button" disabled={Boolean(saving)} onClick={generate} className="btn-secondary flex items-center gap-2 px-4">
              {saving === 'generate' ? <LuLoader className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LuSparkles className="h-4 w-4" aria-hidden="true" />}
              {tr('Generate with AI')}
            </button>
          )}
        </div>
        <p className="mt-1.5 text-sm text-muted">{sec.hint}</p>
        <textarea
          value={draft}
          maxLength={max}
          aria-label={sec.label}
          rows={10}
          placeholder={sec.placeholder}
          onChange={(e) => setDrafts((prev) => ({ ...prev, [sec.id]: e.target.value }))}
          className="input mt-4 resize-y"
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">{draft.length}/{max}</span>
          <button
            type="button"
            disabled={!changed || saving === sec.id}
            onClick={() => save(sec.id)}
            className="btn-primary flex items-center gap-2 px-6 disabled:opacity-50"
          >
            {saving === sec.id ? <LuLoader className="h-4 w-4 animate-spin" /> : <LuCheck className="h-4 w-4" />}
            {tr('Save')}
          </button>
        </div>
      </section>
      )}
    </div>
  );
}
