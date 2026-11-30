import { useSyncExternalStore } from 'react';

// The logged-in account (credit balance, role) and the state of their bot,
// shared by every page. Filled from /api/auth/me.
let state = { user: null, bot: null };
const listeners = new Set();

export function setAccount(next) {
  state = { user: next?.user || null, bot: next?.bot || null };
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

export function formatUsd(n) {
  const value = Number(n || 0);
  return `$${value < 1 ? value.toFixed(3) : value.toFixed(2)}`;
}
