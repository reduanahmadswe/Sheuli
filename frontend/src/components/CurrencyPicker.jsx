import { CURRENCIES, setCurrency, useMoney } from '../lib/money.js';
import { tr } from '../lib/i18n.js';

export default function CurrencyPicker() {
  const { currency } = useMoney();
  return (
    <div role="group" aria-label={tr('Currency')} className="card flex gap-1 p-1">
      {CURRENCIES.map(([code, symbol]) => (
        <button
          key={code}
          type="button"
          aria-pressed={currency === code}
          onClick={() => setCurrency(code)}
          className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${currency === code ? 'bg-accent text-white' : 'text-muted hover:bg-soft hover:text-ink'}`}
        >
          {symbol} {code}
        </button>
      ))}
    </div>
  );
}
