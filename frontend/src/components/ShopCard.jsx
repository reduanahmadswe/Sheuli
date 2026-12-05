// Shared by the Products and Orders pages.
import { tr } from '../lib/i18n.js';
import { shopSymbol } from '../lib/account.js';

export function Card({ title, hint, action, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Notice({ notice }) {
  if (!notice) return null;
  return (
    <p
      role="status"
      className={`rounded-xl border px-3 py-2 text-sm ${notice.error ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-ink'}`}
    >
      {notice.text}
    </p>
  );
}

export const errorText = (err, fallback = tr('Something went wrong. Try again.')) =>
  err.response?.data?.error ? tr(err.response.data.error) : fallback;

export const taka = (n) => `${shopSymbol()}${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
