import api from '../lib/api.js';
import { language, setLanguage } from '../lib/i18n.js';

// The other language is offered by its own name.
export default function LanguageToggle({ className = '', signedIn = false }) {
  const next = language === 'bn' ? 'en' : 'bn';

  const change = async () => {
    // Phone notifications are written on the server, so it needs to know too.
    if (signedIn) await api.put('/settings', { uiLanguage: next }).catch(() => {});
    setLanguage(next);
  };

  return (
    <button
      type="button"
      onClick={change}
      lang={next}
      aria-label={next === 'bn' ? 'বাংলায় দেখুন' : 'View in English'}
      className={`flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-[10px] border border-line bg-card px-3 text-sm font-semibold text-ink transition hover:border-saffron/50 hover:bg-soft sm:h-10 ${className}`}
    >
      {next === 'bn' ? 'বাং' : 'EN'}
    </button>
  );
}
