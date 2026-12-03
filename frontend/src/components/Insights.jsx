import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { getDisplayName } from '../lib/formatContact.js';
import { tr, dateLocale } from '../lib/i18n.js';
import { setRates, useMoney } from '../lib/money.js';
import CurrencyPicker from './CurrencyPicker.jsx';

const RANGES = [7, 30, 90];
export const dayLabel = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' });
const hourLabel = (hour) => `${hour % 12 || 12} ${hour < 12 ? tr('AM') : tr('PM')}`;

export function Stat({ label, value, hint }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-1 break-all text-2xl font-semibold text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

// One measure per chart, so there is one colour and no legend. Each bar can be
// hovered or tabbed to for its value, and the numbers are also in a table.
export function BarChart({ title, rows, format = String, className = 'card p-4 sm:p-5', height = 'h-32' }) {
  const [active, setActive] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(...rows.map((r) => r.value), 0);
  const shown = active === null ? null : rows[active];

  return (
    <figure className={className}>
      <figcaption className="flex items-start justify-between gap-3">
        <span className="text-sm font-semibold text-ink">{title}</span>
        <button type="button" onClick={() => setAsTable(!asTable)} className="text-xs font-semibold text-muted hover:text-ink">
          {asTable ? tr('Show chart') : tr('Show table')}
        </button>
      </figcaption>

      {max === 0 ? (
        <p className="mt-6 text-center text-sm text-muted">{tr('Nothing in this period yet.')}</p>
      ) : asTable ? (
        <div className="mt-3 max-h-48 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-b border-line last:border-none">
                  <th scope="row" className="py-1 font-normal text-muted">
                    {r.label}
                  </th>
                  <td className="py-1 text-right tabular-nums text-ink">{format(r.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="mt-1 h-4 text-xs text-muted" aria-live="polite">
            {shown ? `${shown.label}: ${format(shown.value)}` : tr('Highest: {value}', { value: format(max) })}
          </p>
          <div className={`mt-2 flex ${height} items-stretch gap-0.5 border-b border-line`} onMouseLeave={() => setActive(null)}>
            {rows.map((r, i) => (
              <button
                key={r.label}
                type="button"
                aria-label={`${r.label}: ${format(r.value)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="flex min-w-0 flex-1 items-end justify-center rounded-t hover:bg-soft focus-visible:bg-soft focus-visible:outline-none"
              >
                <span
                  className={`w-full max-w-6 rounded-t bg-accent ${active !== null && active !== i ? 'opacity-50' : ''}`}
                  style={{ height: r.value ? `max(2px, ${(r.value / max) * 100}%)` : 0 }}
                />
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted">
            <span>{rows[0].label}</span>
            <span>{rows[Math.floor(rows.length / 2)].label}</span>
            <span>{rows[rows.length - 1].label}</span>
          </div>
        </>
      )}
    </figure>
  );
}

export default function Insights() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const { money } = useMoney();

  useEffect(() => {
    setFailed(false);
    api
      .get('/insights', { params: { days } })
      .then(({ data: d }) => {
        setRates(d.rates);
        setData(d);
      })
      .catch(() => setFailed(true));
  }, [days]);

  if (failed) return <p className="text-sm text-muted">{tr('Could not load insights.')}</p>;
  if (!data) return <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>;

  const topMax = data.topContacts[0]?.count || 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={days === n}
            onClick={() => setDays(n)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
              days === n ? 'border-saffron bg-saffron/10 text-accent-strong' : 'border-line text-muted hover:text-ink'
            }`}
          >
            {n}{' '}{tr('days')}
          </button>
        ))}
        <CurrencyPicker />
        <span className="text-xs text-muted">{tr('Times are in {timezone}.', { timezone: data.timezone })}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={tr('Messages received')} value={data.totals.received} />
        <Stat label={tr('Replies sent')} value={data.totals.replied} />
        <Stat label={tr('People who wrote')} value={data.totals.people} />
        <Stat label={tr('AI cost')} value={money(data.totals.cost)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart title={tr('Messages received per day')} rows={data.perDay.map((d) => ({ label: dayLabel(d.day), value: d.received }))} />
        <BarChart title={tr('Replies sent per day')} rows={data.perDay.map((d) => ({ label: dayLabel(d.day), value: d.replied }))} />
        <BarChart title={tr('When people write (hour of day)')} rows={data.perHour.map((h) => ({ label: hourLabel(h.hour), value: h.count }))} />
        <BarChart title={tr('AI cost per day')} format={money} rows={data.perDay.map((d) => ({ label: dayLabel(d.day), value: d.cost }))} />
      </div>

      <div className="card p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-ink">{tr('Who writes the most')}</h3>
        {data.topContacts.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{tr('Nothing in this period yet.')}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.topContacts.map((c) => (
              <li key={c.contactId}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate text-ink">{getDisplayName(c.name, c.number, c.contactId)}</span>
                  <span className="tabular-nums text-muted">{c.count}</span>
                </div>
                <div className="mt-1 h-1.5">
                  <div className="h-full rounded-r bg-accent" style={{ width: `${(c.count / topMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
