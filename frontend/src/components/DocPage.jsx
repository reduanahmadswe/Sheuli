import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import PublicHeader from './PublicHeader.jsx';
import { SiteFooter, LEGAL_LINKS } from './Footer.jsx';
import { tr } from '../lib/i18n.js';

// Turns "Section title" into an anchor id.
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Long-form public page (legal documents, FAQ): title, date, contents and sections.
// `sections` is [{ title, body: [string | string[]] }]: a string is a paragraph,
// an array is a bullet list.
export default function DocPage({ title, updated, intro, sections, children }) {
  useEffect(() => {
    document.title = `${title} · Sheuli`;
    window.scrollTo(0, 0);
  }, [title]);

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main id="main" className="px-4 py-16 sm:px-6 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <header className="max-w-3xl">
            <h1 className="page-title">{title}</h1>
            {updated && (
              <p className="mt-3 text-sm text-muted">
                {tr('Last updated')}: <time>{updated}</time>
              </p>
            )}
            {intro && <p className="mt-6 text-lg leading-8 text-muted">{intro}</p>}
          </header>

          <div className="mt-12 grid gap-12 lg:grid-cols-[220px_1fr]">
            {sections?.length > 1 && (
              <nav aria-label={tr('On this page')} className="hidden lg:block">
                <div className="sticky top-24">
                  <p className="text-sm font-medium text-ink">{tr('On this page')}</p>
                  <ol className="mt-3 space-y-1 border-l border-line">
                    {sections.map((s) => (
                      <li key={s.title}>
                        <a
                          href={`#${slug(s.title)}`}
                          className="-ml-px block border-l border-transparent py-1 pl-3 text-sm text-muted transition-colors hover:border-saffron hover:text-ink"
                        >
                          {s.title}
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              </nav>
            )}

            <div className={`max-w-3xl ${sections?.length > 1 ? '' : 'lg:col-span-2'}`}>
              {sections?.map((s) => (
                <section key={s.title} id={slug(s.title)} className="scroll-mt-24 border-t border-line py-8 first:border-t-0 first:pt-0">
                  <h2 className="text-xl font-medium text-brand">{s.title}</h2>
                  <div className="mt-3 max-w-[36rem] space-y-4 text-[15px] leading-7 text-ink/85">
                    {s.body.map((part, i) =>
                      Array.isArray(part) ? (
                        <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-muted">
                          {part.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p key={i}>{part}</p>
                      )
                    )}
                  </div>
                </section>
              ))}
              {children}

              <p className="mt-12 border-t border-line pt-6 text-sm text-muted">
                {tr('See also')}:{' '}
                {LEGAL_LINKS.filter((l) => l.label !== title).map((l, i) => (
                  <span key={l.to}>
                    {i > 0 && ' · '}
                    <Link to={l.to} className="text-accent-strong underline-offset-4 hover:underline">
                      {l.label}
                    </Link>
                  </span>
                ))}
                {' · '}
                <Link to="/faq" className="text-accent-strong underline-offset-4 hover:underline">
                  {tr('FAQ')}
                </Link>
              </p>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
