import { LuBriefcase, LuUserRound, LuCheck } from 'react-icons/lu';
import { tr } from '../lib/i18n.js';

const TYPES = [
  { value: 'personal', icon: LuUserRound, title: tr('Personal'), text: tr('Replies for you, with your modes and calendar.') },
  { value: 'business', icon: LuBriefcase, title: tr('Business'), text: tr('Answers customers about your business.') }
];

export default function AccountTypeChoice({ value, onChange }) {
  return (
    <fieldset>
      <legend className="label">{tr('Account type')}</legend>
      <div className="grid grid-cols-2 gap-2">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={value === t.value}
            onClick={() => onChange(t.value)}
            className={`rounded-2xl border p-3 text-left ${value === t.value ? 'border-saffron bg-saffron/10' : 'border-line bg-card hover:border-saffron/50'}`}
          >
            <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
              <span className="flex items-center gap-2">
                <t.icon className="h-4 w-4" aria-hidden="true" />
                {t.title}
              </span>
              {value === t.value && <LuCheck className="text-accent-strong" aria-hidden="true" />}
            </span>
            <span className="mt-1 block text-xs text-muted">{t.text}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
