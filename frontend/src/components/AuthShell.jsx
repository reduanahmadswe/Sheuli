import { Link } from 'react-router-dom';
import { LuArrowLeft } from 'react-icons/lu';
import { Brand } from './Logo.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import LanguageToggle from './LanguageToggle.jsx';
import { MadeBy } from './Footer.jsx';
import { tr } from '../lib/i18n.js';

// The plain page around "forgot password" and "set a new password".
export default function AuthShell({ title, intro, children }) {
  return (
    <main className="flex min-h-screen flex-col bg-page px-4 py-6 sm:px-8">
      <div className="flex items-center justify-between gap-2">
        <Link to="/login" className="btn-ghost -ml-3 px-3">
          <LuArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{tr('Back to log in')}</span>
        </Link>
        <div className="flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <Link to="/" aria-label={tr('Back to home')} className="mb-8 self-start rounded-xl">
          <Brand size={44} tagline={tr('A product of Bornosoft')} />
        </Link>
        <h1 className="font-display text-3xl font-medium tracking-tight text-brand">{title}</h1>
        {intro && <p className="mt-2 text-sm text-muted">{intro}</p>}
        <div className="mt-6">{children}</div>
      </div>
      <div className="flex justify-center">
        <MadeBy className="text-xs" />
      </div>
    </main>
  );
}

export function FormError({ id = 'auth-error', children }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
      {children}
    </p>
  );
}

export function FormDone({ children }) {
  return (
    <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 text-sm text-ink">
      {children}
    </p>
  );
}
