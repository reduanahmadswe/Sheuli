import { Link } from 'react-router-dom';
import { Brand } from './Logo.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import LanguageToggle from './LanguageToggle.jsx';
import { tr } from '../lib/i18n.js';

// Sections of the landing page. Plain links so they also work from other
// pages (the landing page scrolls to the hash once it has rendered).
export const SITE_NAV = [
  { href: '/#business', label: tr('Business') },
  { href: '/#features', label: tr('Features') },
  { href: '/#how', label: tr('How it works') },
  { href: '/#pricing', label: tr('Pricing') },
  { href: '/faq', label: tr('FAQ') }
];

export default function PublicHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" aria-label="Sheuli" className="rounded-[10px]">
          <Brand size={36} tagline={tr('A product of Bornosoft')} />
        </Link>
        <nav aria-label={tr('Main')} className="hidden items-center gap-1 md:flex">
          {SITE_NAV.map((n) => (
            <a key={n.href} href={n.href} className="rounded-[10px] px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-soft hover:text-ink">
              {n.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <LanguageToggle className="hidden min-[420px]:flex" />
          <ThemeToggle />
          <Link to="/login" className="btn-ghost hidden sm:inline-flex">
            {tr('Log in')}
          </Link>
          <Link to="/login?mode=signup" className="btn-primary">
            {tr('Register')}
          </Link>
        </div>
      </div>
    </header>
  );
}
