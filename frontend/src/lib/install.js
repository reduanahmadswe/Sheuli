import { useSyncExternalStore } from 'react';

// The browser offers "install" once, early; keep the offer until the user asks.
let offer = null;
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

export function registerApp() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    notify();
  });
  // Only the built site: a cache in front of the dev server gets in the way.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export const isIos = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent);

export async function promptInstall() {
  if (!offer) return false;
  const event = offer;
  offer = null;
  notify();
  await event.prompt();
  return (await event.userChoice).outcome === 'accepted';
}

export function useCanInstall() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => Boolean(offer)
  );
}
