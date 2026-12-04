// Web push without a library. The push itself is empty: it only wakes the
// service worker, which then asks this server what happened. So no chat content
// goes through Google's, Mozilla's or Apple's push service.
import crypto from 'node:crypto';
import logger from './logger.js';
import { getSetting, setSetting, listPushSubscriptions, removePushSubscription, addNotification } from './db.js';
import { createThrottle } from './conversation.js';

// The browser hands us the address to call, so only real push services are
// allowed; anything else could point the server at an internal machine.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)?push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/
];

export function isAllowedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

const base64url = (value) => Buffer.from(value).toString('base64url');

// One key pair per account, made on first use and kept in its database.
export function getVapidKeys() {
  let keys = getSetting('vapidKeys', null);
  if (keys?.publicKey && keys?.privateJwk) return keys;
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  keys = { publicKey: point.toString('base64url'), privateJwk: jwk };
  setSetting('vapidKeys', keys);
  return keys;
}

export function vapidHeader(endpoint, keys, subject, now = Date.now()) {
  const header = base64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = base64url(
    JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })
  );
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), {
    key: crypto.createPrivateKey({ key: keys.privateJwk, format: 'jwk' }),
    dsaEncoding: 'ieee-p1363'
  });
  return `vapid t=${header}.${claims}.${signature.toString('base64url')}, k=${keys.publicKey}`;
}

async function wake(endpoint, keys, send) {
  const subject = process.env.PUSH_SUBJECT || 'mailto:admin@example.com';
  const response = await send(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: vapidHeader(endpoint, keys, subject), TTL: '3600', Urgency: 'high', 'Content-Length': '0' }
  });
  // The browser dropped this subscription.
  if (response.status === 404 || response.status === 410) removePushSubscription(endpoint);
  else if (!response.ok) logger.warn({ status: response.status }, 'Push service refused a notification');
}

const TEXT = {
  urgent: { en: 'Urgent message', bn: 'জরুরি মেসেজ' },
  draft: { en: 'A reply is waiting for you', bn: 'একটা উত্তর আপনার অনুমোদনের অপেক্ষায়' },
  reminder: { en: 'Reminder', bn: 'রিমাইন্ডার' },
  whatsapp: { en: 'WhatsApp disconnected', bn: 'WhatsApp সংযোগ বিচ্ছিন্ন' },
  telegram: { en: 'Telegram bot disconnected', bn: 'Telegram bot সংযোগ বিচ্ছিন্ন' },
  test: { en: 'Notifications are working', bn: 'নোটিফিকেশন কাজ করছে' },
  order: { en: 'New order', bn: 'নতুন অর্ডার' },
  email: { en: 'Email waiting for approval', bn: 'অনুমোদনের অপেক্ষায় ইমেইল' },
  handoff: { en: 'Sheuli needs your answer', bn: 'শিউলি আপনার উত্তর চাইছে' }
};
const URLS = { urgent: '/messages', draft: '/messages', reminder: '/', whatsapp: '/', telegram: '/account', test: '/settings', order: '/orders', email: '/email', handoff: '/messages' };

// The same kind of event does not buzz the phone again and again.
const throttles = { urgent: createThrottle(60000), draft: createThrottle(60000), whatsapp: createThrottle(3600000), telegram: createThrottle(3600000), email: createThrottle(60000), handoff: createThrottle(60000) };

export async function notify(kind, body = '', { send = fetch } = {}) {
  const subscriptions = listPushSubscriptions();
  if (!subscriptions.length) return 0;
  if (throttles[kind] && !throttles[kind](body || kind)) return 0;

  const language = getSetting('uiLanguage', 'en') === 'bn' ? 'bn' : 'en';
  addNotification({ title: TEXT[kind][language], body: String(body).slice(0, 160), url: URLS[kind], tag: kind });

  const keys = getVapidKeys();
  await Promise.all(
    subscriptions.map(({ endpoint }) =>
      wake(endpoint, keys, send).catch((err) => logger.warn({ err: err?.message || err }, 'Could not send a notification'))
    )
  );
  return subscriptions.length;
}
