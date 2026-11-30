// English or Bangla. The English text is the key, so anything without a
// translation still reads correctly. Changing language reloads the page, which
// lets labels built when a file loads stay simple constants.
import bn from './bn.js';

const KEY = 'aih-lang';

function savedLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'bn') return saved;
  } catch {
    // Private mode: fall back to the device language.
  }
  return window.navigator.language?.toLowerCase().startsWith('bn') ? 'bn' : 'en';
}

export const language = typeof window === 'undefined' ? 'en' : savedLanguage();
export const dateLocale = language === 'bn' ? 'bn-BD' : [];

if (typeof document !== 'undefined') document.documentElement.lang = language;

// tr('Step {n} of {total}', { n: 1, total: 4 })
export function tr(text, vars) {
  let out = language === 'bn' && Object.hasOwn(bn, text) ? bn[text] : text;
  for (const [name, value] of Object.entries(vars || {})) out = out.split(`{${name}}`).join(String(value));
  return out;
}

export function setLanguage(next) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice then lasts only until the page closes.
  }
  window.location.reload();
}
