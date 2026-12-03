import { LuArrowUpRight } from 'react-icons/lu';
import { Link } from 'react-router-dom';
import { Brand } from './Logo.jsx';
import { tr } from '../lib/i18n.js';

export const BORNOSOFT_URL = 'https://bornosoft.bd';

// Bornosoft's own lockup (mark + two-colour wordmark), as on bornosoft.bd.
export function BornosoftLogo({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} translate="no">
      <img src="/brand/bornosoft-mark.png" alt="" width="24" height="24" className="h-6 w-auto shrink-0" loading="lazy" />
      <span className="font-sans text-base font-bold leading-none tracking-[-0.03em]">
        <span className="text-[#7B2CBF] dark:text-white">Borno</span>
        <span className="text-[#2E9200] dark:text-[#7FE51A]">Soft</span>
      </span>
    </span>
  );
}

// "A product of Bornosoft" with a link to bornosoft.bd.
export function MadeBy({ className = '' }) {
  return (
    <a
      href={BORNOSOFT_URL}
      target="_blank"
      rel="noopener"
      className={`group inline-flex min-h-[44px] items-center gap-2 rounded-full text-sm text-muted transition hover:text-ink ${className}`}
      aria-label={tr('A product of Bornosoft (opens bornosoft.bd)')}
    >
      <span>{tr('A product of')}</span>
      <BornosoftLogo />
      <LuArrowUpRight className="h-3.5 w-3.5 opacity-60 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
    </a>
  );
}

export const LEGAL_LINKS = [
  { to: '/terms', label: tr('Terms & Conditions') },
  { to: '/privacy', label: tr('Privacy Policy') },
  { to: '/cookies', label: tr('Cookie Policy') },
  { to: '/refunds', label: tr('Refund Policy') },
  { to: '/acceptable-use', label: tr('Acceptable Use Policy') },
  { to: '/data-deletion', label: tr('Data Deletion') },
  { to: '/disclaimer', label: tr('Disclaimer') }
];

const PRODUCT_LINKS = [
  { href: '/#business', label: tr('Business') },
  { href: '/#features', label: tr('Features') },
  { href: '/#how', label: tr('How it works') },
  { href: '/#pricing', label: tr('Pricing') }
];

const SUPPORT_LINKS = [
  { to: '/faq', label: tr('FAQ') },
  { to: '/login', label: tr('Log in') },
  { to: '/login?mode=signup', label: tr('Create account') }
];

const linkClass = 'inline-flex min-h-[32px] items-center text-sm text-muted transition-colors hover:text-ink';

function Column({ title, children }) {
  return (
    <div>
      <p className="text-sm font-medium text-ink">{title}</p>
      <ul className="mt-3 space-y-1">{children}</ul>
    </div>
  );
}

// Full footer for the public pages.
export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-line bg-card">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Brand size={40} />
            <p className="mt-5 max-w-sm text-sm leading-6 text-muted">
              {tr('Sheuli answers your WhatsApp while you are busy, in Bangla, Banglish or English. For a business it also takes orders and answers email.')}
            </p>
            <dl className="mt-6 grid max-w-sm grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-sm">
              <div className="bg-card p-3">
                <dt className="text-muted">{tr('To start')}</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{tr('10,000 free points')}</dd>
              </div>
              <div className="bg-card p-3">
                <dt className="text-muted">{tr('Text reply')}</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{tr('≈ 3 points')}</dd>
              </div>
              <div className="bg-card p-3">
                <dt className="text-muted">{tr('Photo reading')}</dt>
                <dd className="mt-0.5 font-medium tabular-nums text-ink">{tr('≈ 5 points')}</dd>
              </div>
              <div className="bg-card p-3">
                <dt className="text-muted">{tr('Pay with')}</dt>
                <dd className="mt-0.5 font-medium text-ink">{tr('bKash, Nagad, QR')}</dd>
              </div>
            </dl>
          </div>

          {/* Side by side on phones, so the footer stays short. */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:col-span-3 lg:gap-12">
          <nav aria-label={tr('Product')}>
            <Column title={tr('Product')}>
              {PRODUCT_LINKS.map((l) => (
                <li key={l.href}>
                  <a href={l.href} className={linkClass}>
                    {l.label}
                  </a>
                </li>
              ))}
            </Column>
          </nav>

          <nav aria-label={tr('Support')}>
            <Column title={tr('Support')}>
              {SUPPORT_LINKS.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
              <li>
                <a href={BORNOSOFT_URL} target="_blank" rel="noopener" className={`${linkClass} gap-1`}>
                  {tr('Contact Bornosoft')} <LuArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </li>
            </Column>
          </nav>

          <nav aria-label={tr('Legal')} className="col-span-2 sm:col-span-1">
            <Column title={tr('Legal')}>
              {LEGAL_LINKS.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </Column>
          </nav>
          </div>
        </div>
      </div>

      <div className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-sm text-muted sm:px-6 md:flex-row md:items-center md:justify-between">
          <p>
            © {year} Sheuli · {tr('All rights reserved.')}
          </p>
          <MadeBy />
          <p>{tr('Built in Bangladesh, for Bangladesh')}</p>
        </div>
      </div>
    </footer>
  );
}

// Slim footer inside the signed-in app.
export function AppFooter() {
  return (
    <footer className="mt-12 flex flex-col items-center justify-between gap-2 border-t border-line pt-5 text-xs text-muted sm:flex-row">
      <p className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <span>© {new Date().getFullYear()} Sheuli</span>
        {LEGAL_LINKS.map((l) => (
          <Link key={l.to} to={l.to} className="transition-colors hover:text-ink">
            {l.label}
          </Link>
        ))}
        <Link to="/faq" className="transition-colors hover:text-ink">
          {tr('FAQ')}
        </Link>
      </p>
      <MadeBy className="shrink-0 whitespace-nowrap" />
    </footer>
  );
}
