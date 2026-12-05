import { useSyncExternalStore } from 'react';
import { tr } from './i18n.js';

// The logged-in account (credit balance, role) and the state of their bot,
// shared by every page. Filled from /api/auth/me.
let state = { user: null, bot: null, emailEnabled: false, freePoints: 10000, currency: 'BDT' };

export const SHOP_CURRENCIES = { BDT: '৳', USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'AED ', SAR: 'SAR ', MYR: 'RM ' };
// The business's own currency, for product, order and invoice amounts.
export const shopSymbol = () => SHOP_CURRENCIES[state.currency] || '৳';
const listeners = new Set();

export function setAccount(next) {
  state = {
    user: next?.user || null,
    bot: next?.bot || null,
    emailEnabled: Boolean(next?.emailEnabled),
    currency: next?.currency || 'BDT',
    freePoints: Number(next?.freePoints) || 10000
  };
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAccount() {
  return useSyncExternalStore(subscribe, () => state);
}

// Super admins manage accounts only; they have no WhatsApp assistant.
export function isSuperAdmin(user) {
  return user?.role === 'superadmin';
}

// People see credit as points, never dollars. Inside, the server keeps USD
// (what AI costs are priced in): 1 USD = 10,000 points (backend/billing.js).
export const POINTS_PER_USD = 10000;

export function toPoints(usd) {
  return Number(usd || 0) * POINTS_PER_USD;
}

// "12,345 points"; small amounts, like one reply, keep one decimal.
export function formatPoints(usd, { unit = true } = {}) {
  const points = toPoints(usd);
  const shown =
    Math.abs(points) < 10 && points !== 0
      ? points.toLocaleString('en-IN', { maximumFractionDigits: 1 })
      : Math.round(points).toLocaleString('en-IN');
  return unit ? `${shown} ${tr('points')}` : shown;
}

// Kept so every place that showed money now shows points.
export const formatUsd = formatPoints;
