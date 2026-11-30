import api from './api.js';

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;

async function registration() {
  if (!pushSupported()) return null;
  return (await navigator.serviceWorker.getRegistration()) || null;
}

const toBytes = (base64url) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const sameKey = (buffer, bytes) => {
  const current = new Uint8Array(buffer || []);
  return current.length === bytes.length && current.every((byte, i) => byte === bytes[i]);
};

export async function pushEnabled() {
  const reg = await registration();
  return Boolean(reg && Notification.permission === 'granted' && (await reg.pushManager.getSubscription()));
}

// Returns null on success, or why notifications could not be turned on.
export async function enablePush() {
  const reg = await registration();
  if (!reg) return 'This browser cannot show notifications here.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked in your browser settings.';

  const { data } = await api.get('/push/key');
  const key = toBytes(data.publicKey);
  let subscription = await reg.pushManager.getSubscription();
  // A subscription made for another account on this device cannot be reused.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api.post('/push/subscription', { endpoint: subscription.endpoint });
  return null;
}

// Also run on log out, so this device stops hearing about this account.
export async function disablePush() {
  const reg = await registration();
  const subscription = await reg?.pushManager.getSubscription();
  if (!subscription) return;
  await api.delete('/push/subscription', { data: { endpoint: subscription.endpoint } }).catch(() => {});
  await subscription.unsubscribe();
}
