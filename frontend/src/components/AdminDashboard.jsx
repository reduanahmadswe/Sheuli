import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { tr, dateLocale } from '../lib/i18n.js';

// Super admin overview: money in, points used, people joining. One main
// chart; everything else is a figure or a ranked list.

const METRICS = [
  { key: 'revenueBdt', label: tr('Revenue'), format: (n) => `৳${Math.round(n).toLocaleString('en-IN')}` },
  { key: 'pointsUsed', label: tr('Points used'), format: (n) => Math.round(n).toLocaleString('en-IN') },
  { key: 'signups', label: tr('Sign ups'), format: (n) => Math.round(n).toLocaleString('en-IN') }
];
const RANGES = [7, 30, 90];
const KIND_LABEL = {
  chat: tr('Replies'),
  image: tr('Image reading'),
  voice: tr('Voice notes'),
  tts: tr('Voice replies'),
  summary: tr('Daily summary'),
  memory: tr('Contact memory'),
  test: tr('Test chat')
};

const taka = (n) => `৳${Math.round(n).toLocaleString('en-IN')}`;
const num = (n) => Math.round(n).toLocaleString('en-IN');
const dayLabel = (day, opts = { day: 'numeric', month: 'short' }) => new Date(`${day}T00:00:00Z`).toLocaleDateString(dateLocale, { timeZone: 'UTC', ...opts });

function Figure({ label, value, note, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`card p-5 text-left ${onClick ? 'transition-colors hover:border-ink/20' : ''}`}
    >
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 text-[28px] font-medium leading-none tabular-nums text-ink">{value}</p>
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </Tag>
  );
}

// Bars on a muted grid; the latest day carries the accent.
function BarChart({ series, metric }) {
  const [hover, setHover] = useState(null);
  const values = series.map((d) => d[metric.key]);
  const max = Math.max(1, ...values);
  const nice = (() => {
    const p = 10 ** Math.floor(Math.log10(max));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= max) || max;
  })();
  const W = 720;
  const H = 260;
  const pad = { l: 52, r: 8, t: 12, b: 28 };
  const cw = W - pad.l - pad.r;
  const ch = H - pad.t - pad.b;
  const step = cw / series.length;
  const bw = Math.max(2, Math.min(18, step * 0.62));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * nice);
  const labelEvery = Math.ceil(series.length / 7);
  const total = values.reduce((a, b) => a + b, 0);
  const shown = hover ?? series.length - 1;

  return (
    <figure>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <p className="text-sm text-muted">
          {hover === null ? tr('Total in this period') : dayLabel(series[hover].day, { weekday: 'short', day: 'numeric', month: 'short' })}
        </p>
        <p className="text-2xl font-medium tabular-nums text-ink">{metric.format(hover === null ? total : values[shown])}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${metric.label}: ${metric.format(total)}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => {
          const y = pad.t + ch - (t / nice) * ch;
          return (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="rgb(var(--ink) / 0.08)" />
              <text x={pad.l - 8} y={y + 4} textAnchor="end" className="fill-muted font-mono" fontSize="11">
                {metric.format(t)}
              </text>
            </g>
          );
        })}
        {series.map((d, i) => {
          const h = (values[i] / nice) * ch;
          const x = pad.l + i * step + (step - bw) / 2;
          const latest = i === series.length - 1;
          const active = hover === i;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + i * step} y={pad.t} width={step} height={ch} fill="transparent" />
              <rect
                x={x}
                y={pad.t + ch - Math.max(values[i] ? 2 : 0, h)}
                width={bw}
                height={Math.max(values[i] ? 2 : 0, h)}
                rx={Math.min(3, bw / 2)}
                fill={latest || active ? 'rgb(var(--saffron))' : 'rgb(var(--ink) / 0.22)'}
              />
              {i % labelEvery === 0 && (
                <text x={pad.l + i * step + step / 2} y={H - 8} textAnchor="middle" className="fill-muted font-mono" fontSize="11">
                  {dayLabel(d.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{metric.label}</caption>
        <tbody>
          {series.map((d, i) => (
            <tr key={d.day}>
              <th scope="row">{d.day}</th>
              <td>{metric.format(values[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// A short ranked list with a thin bar for each row.
function RankList({ title, rows, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="card p-5">
      <h2 className="section-title">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-ink">{r.label}</span>
                <span className="shrink-0 tabular-nums text-muted">{r.display}</span>
              </div>
              <div className="mt-1.5 h-1 rounded-full bg-ink/[0.06]">
                <div className="h-1 rounded-full bg-ink/30" style={{ width: `${(r.value / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function AdminDashboard({ users, onOpenPayments, flash }) {
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState(METRICS[0]);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .get('/admin/stats', { params: { days } })
        .then(({ data }) => live && setStats(data))
        .catch((err) => flash?.(tr(err.response?.data?.error || 'Could not load figures'), true));
    load();
    const timer = setInterval(load, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [days, flash]);

  if (!stats) return <p className="text-sm text-muted">{tr('Loading…')}</p>;
  const t = stats.totals;
  const change = t.revenueLastMonthBdt ? Math.round(((t.revenueThisMonthBdt - t.revenueLastMonthBdt) / t.revenueLastMonthBdt) * 100) : null;
  const pointsUsed = stats.series.reduce((a, d) => a + d.pointsUsed, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure
          label={tr('Revenue this month')}
          value={taka(t.revenueThisMonthBdt)}
          note={change === null ? tr('{total} in total', { total: taka(t.revenueBdt) }) : tr('{change}% vs last month', { change: change > 0 ? `+${change}` : change })}
        />
        <Figure
          label={tr('Payments waiting')}
          value={num(t.pending)}
          note={t.pending ? tr('Open payments to approve') : tr('Nothing to check')}
          onClick={onOpenPayments}
        />
        <Figure
          label={tr('Users')}
          value={num(users?.users ?? 0)}
          note={tr('{buyers} have bought points', { buyers: num(t.buyers) })}
        />
        <Figure
          label={tr('Points used')}
          value={num(pointsUsed)}
          note={tr('last {days} days · {sold} sold in total', { days, sold: num(t.pointsSold) })}
        />
      </div>

      <section className="card p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label={tr('Chart')} className="flex gap-1 rounded-[10px] border border-line bg-soft p-1">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={metric.key === m.key}
                onClick={() => setMetric(m)}
                className={`min-h-[32px] rounded-md px-3 text-sm font-medium transition-colors ${metric.key === m.key ? 'bg-card text-ink shadow-card' : 'text-muted hover:text-ink'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div role="tablist" aria-label={tr('Period')} className="flex gap-1 rounded-[10px] border border-line bg-soft p-1">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={days === r}
                onClick={() => setDays(r)}
                className={`min-h-[32px] rounded-md px-3 text-sm font-medium tabular-nums transition-colors ${days === r ? 'bg-card text-ink shadow-card' : 'text-muted hover:text-ink'}`}
              >
                {tr('{n} days', { n: r })}
              </button>
            ))}
          </div>
        </div>
        <BarChart series={stats.series} metric={metric} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <RankList
          title={tr('Most active users')}
          empty={tr('No usage yet.')}
          rows={stats.topUsers.map((u) => ({
            key: u.id,
            label: u.name ? `${u.name} · ${u.email}` : u.email,
            value: u.points,
            display: `${num(u.points)} ${tr('points')}`
          }))}
        />
        <RankList
          title={tr('Where points go')}
          empty={tr('No usage yet.')}
          rows={stats.byKind.map((k) => ({
            key: k.kind,
            label: KIND_LABEL[k.kind] || k.kind,
            value: k.points,
            display: `${num(k.points)} · ${tr('{n} calls', { n: num(k.calls) })}`
          }))}
        />
      </div>
    </div>
  );
}
