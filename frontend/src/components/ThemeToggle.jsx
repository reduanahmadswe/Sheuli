import { LuSun, LuMoon } from 'react-icons/lu';
import { useState } from 'react';
import { tr } from '../lib/i18n.js';

// The initial class is set by the inline script in index.html, so the page never
// flashes the wrong theme; this button only flips and remembers it.
export default function ThemeToggle({ className = '' }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next ? '#000000' : '#FFFBF5');
    try {
      localStorage.setItem('sheuli-theme', next ? 'dark' : 'light');
    } catch {
      // Private mode — the choice just won't persist.
    }
    setDark(next);
  };

  const label = dark ? tr('Switch to light mode') : tr('Switch to dark mode');

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-lg text-ink transition hover:border-saffron/50 hover:bg-soft sm:h-10 sm:w-10 ${className}`}
    >
      {dark ? <LuSun aria-hidden="true" /> : <LuMoon aria-hidden="true" />}
    </button>
  );
}
