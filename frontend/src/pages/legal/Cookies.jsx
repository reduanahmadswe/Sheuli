import DocPage from '../../components/DocPage.jsx';
import { tr } from '../../lib/i18n.js';

// Lists exactly what the site stores in the browser (backend/gateway.js
// cookie, ThemeToggle, i18n, sw.js). Keep in step with the code.
const STORED = [
  { name: 'aih_uid', kind: 'Cookie', purpose: 'Keeps you signed in. Signed, HTTP-only, sent only to Sheuli.', lasts: '30 days, or until you log out' },
  { name: 'sheuli-theme', kind: 'Local storage', purpose: 'Remembers light or dark mode.', lasts: 'Until you clear it' },
  { name: 'aih-lang', kind: 'Local storage', purpose: 'Remembers English or Bangla.', lasts: 'Until you clear it' },
  { name: 'sheuli-v2', kind: 'App cache', purpose: 'Lets the installed app open an offline page when there is no internet.', lasts: 'Until the app updates' }
];

const SECTIONS = [
  {
    title: 'The short version',
    body: [
      'Sheuli uses one cookie, to keep you signed in, and remembers two display preferences. There are no advertising cookies, no tracking pixels and no analytics cookies, so there is nothing to accept or decline.'
    ]
  },
  {
    title: 'Third parties',
    body: [
      'The site loads its typefaces from Google Fonts, so your browser connects to Google to download them. Google does not set cookies for this. If you enable phone notifications, your browser’s push service delivers them.'
    ]
  },
  {
    title: 'Managing them',
    body: [
      'You can delete cookies and site data in your browser settings at any time. If you remove the sign-in cookie you will need to log in again; removing the preferences just resets the theme and language.'
    ]
  },
  {
    title: 'Changes and contact',
    body: [
      'If we ever add a cookie that is not strictly needed, we will update this page and ask for your consent first. Questions: contact Bornosoft through bornosoft.bd.'
    ]
  }
];

export default function Cookies() {
  return (
    <DocPage
      title={tr('Cookie Policy')}
      updated="1 December 2026"
      intro={tr('Exactly what Sheuli stores in your browser, and why.')}
      sections={SECTIONS.slice(0, 1)}
    >
      <section className="border-t border-line py-8">
        <h2 className="text-xl font-medium text-brand">{tr('What we store')}</h2>
        <div className="mt-4 overflow-hidden rounded-xl border border-line">
          <table className="stack-table w-full text-left text-sm">
            <thead className="bg-soft text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{tr('Name')}</th>
                <th className="px-4 py-3 font-medium">{tr('Type')}</th>
                <th className="px-4 py-3 font-medium">{tr('Purpose')}</th>
                <th className="px-4 py-3 font-medium">{tr('Kept for')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-card">
              {STORED.map((c) => (
                <tr key={c.name}>
                  <td data-label={tr('Name')} className="px-4 py-3 font-mono text-[13px] text-ink">
                    {c.name}
                  </td>
                  <td data-label={tr('Type')} className="px-4 py-3 text-muted">
                    {c.kind}
                  </td>
                  <td data-label={tr('Purpose')} className="px-4 py-3 text-ink/85">
                    {c.purpose}
                  </td>
                  <td data-label={tr('Kept for')} className="px-4 py-3 text-muted">
                    {c.lasts}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {SECTIONS.slice(1).map((s) => (
        <section key={s.title} className="border-t border-line py-8">
          <h2 className="text-xl font-medium text-brand">{s.title}</h2>
          {s.body.map((p) => (
            <p key={p} className="mt-3 text-[15px] leading-7 text-ink/85">
              {p}
            </p>
          ))}
        </section>
      ))}
    </DocPage>
  );
}
