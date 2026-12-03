// Activity and spending on one panel: each total is a tab, and the chosen one
// is drawn day by day. Email joins the row for business accounts.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../lib/api.js';
import { BarChart, dayLabel } from './Insights.jsx';
import CurrencyPicker from './CurrencyPicker.jsx';
import { setRates, useMoney } from '../lib/money.js';
import { formatPoints } from '../lib/account.js';
import { tr } from '../lib/i18n.js';

const RANGES = [7, 30];
const sum = (rows, field) => rows.reduce((total, d) => total + d[field], 0);

export default function DashboardCharts() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState('cost');
  const { money } = useMoney();

  useEffect(() => {
    let stopped = false;
    const load = () =>
      api
        .get('/insights', { params: { days } })
        .then(({ data: d }) => {
          if (stopped) return;
          setRates(d.rates);
          setData(d);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [days]);

  if (!data) return null;
  const metrics = [
    { id: 'cost', label: tr('Spent'), title: tr('Cost per day'), rows: data.perDay, field: 'cost', format: money },
    { id: 'replied', label: tr('Replies sent'), title: tr('Replies sent per day'), rows: data.perDay, field: 'replied' },
    { id: 'received', label: tr('Messages received'), title: tr('Messages received per day'), rows: data.perDay, field: 'received' },
    ...(data.email
      ? [
          { id: 'mailReplied', label: tr('Email replies'), title: tr('Email replies per day'), rows: data.email, field: 'replied' },
          { id: 'mailReceived', label: tr('Email received'), title: tr('Email received per day'), rows: data.email, field: 'received' }
        ]
      : [])
  ];
  const metric = metrics.find((m) => m.id === picked) || metrics[0];

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6 sm:pt-5">
        <h2 className="text-base font-semibold text-ink">{tr('Activity and spending')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={tr('Period')} className="card flex gap-1 p-1">
            {RANGES.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={days === n}
                onClick={() => setDays(n)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${days === n ? 'bg-soft text-ink' : 'text-muted hover:text-ink'}`}
              >
                {n} {tr('days')}
              </button>
            ))}
          </div>
          <CurrencyPicker />
        </div>
      </div>

      <div className="flex flex-wrap border-y border-line">
        {metrics.map((m) => {
          const total = sum(m.rows, m.field);
          const on = m.id === metric.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked(m.id)}
              className={`min-w-[6.5rem] flex-1 border-b-2 px-4 py-3 text-left sm:min-w-[8.5rem] sm:px-6 ${on ? 'border-accent bg-soft/60' : 'border-transparent hover:bg-soft/40'}`}
            >
              <span className="block text-xs font-medium text-muted">{m.label}</span>
              <span className="mt-1 block whitespace-nowrap text-xl font-semibold text-ink sm:text-2xl">{m.format ? m.format(total) : total}</span>
            </button>
          );
        })}
      </div>

      <BarChart
        key={metric.id}
        title={metric.title}
        format={metric.format}
        rows={metric.rows.map((d) => ({ label: dayLabel(d.day), value: d[metric.field] }))}
        className="p-4 sm:px-6 sm:py-5"
        height="h-44"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-muted sm:px-6">
        <span>
          {tr('Average per day: {amount}', { amount: money(data.totals.cost / days) })} ({formatPoints(data.totals.cost)}). {tr('Amounts include VAT. Dollar and euro figures are approximate.')}
        </span>
        {data.email && <Link to="/email" className="font-semibold text-accent-strong underline">{tr('Open email')}</Link>}
      </div>
    </section>
  );
}
