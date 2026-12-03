// Spending shown as money: taka unless the person picks dollars or euros. The
// server sends what one unit of internal credit costs in each (billing.js).
import { useSyncExternalStore } from 'react';

export const CURRENCIES = [
  ['BDT', '৳'],
  ['USD', '$'],
  ['EUR', '€']
];
const KEY = 'sheuli.currency';
const read = () => {
  try {
    const saved = localStorage.getItem(KEY);
    return CURRENCIES.some(([code]) => code === saved) ? saved : 'BDT';
  } catch {
    return 'BDT';
  }
};

let state = { currency: read(), rates: { BDT: 159.39, USD: 1.265, EUR: 1.084 } };
const listeners = new Set();
const set = (next) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const setRates = (rates) => rates && set({ rates });

export function setCurrency(currency) {
  try {
    localStorage.setItem(KEY, currency);
  } catch {
    /* private browsing: the choice lasts until the page closes */
  }
  set({ currency });
}

export function useMoney() {
  const { currency, rates } = useSyncExternalStore(subscribe, () => state);
  const symbol = CURRENCIES.find(([code]) => code === currency)[1];
  const money = (usd) => {
    const amount = Number(usd || 0) * rates[currency];
    // One reply costs a fraction of a taka: keep enough digits to see it.
    const digits = amount !== 0 && Math.abs(amount) < 1 ? 3 : 2;
    return `${symbol}${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
  };
  return { currency, money };
}
