// Telling a customer, in the chat they ordered from, that their order moved:
// confirmed, shipped (with courier and tracking number), delivered, returned,
// refunded or cancelled. The owner can turn it off for everything or for one
// change. It never uses AI and never costs credit. A problem here never undoes
// the status change; the owner is told whether the customer was reached.
import logger from './logger.js';
import { getContact, logMessage, getRecentConversation } from './db.js';
import { accountProfile } from './account.js';
import { detectLanguageHint } from './ai.js';
import { windowOpen } from './broadcast.js';
import { emitMessage } from './pipeline.js';
import { getOrder } from './orders.js';
import { adapterFor } from './platforms/registry.js';
import { platformOf } from './platforms/ids.js';

const SEND_TIMEOUT_MS = 20_000;

const WORDS = {
  english: {
    confirmed: (n) => `Your order #${n} is confirmed. We will let you know when it ships.`,
    processing: (n) => `Your order #${n} is being prepared.`,
    shipped: (n) => `Your order #${n} has been shipped.`,
    delivered: (n) => `Your order #${n} has been delivered. Thank you for shopping with us!`,
    return_requested: (n) => `We received your return request for order #${n}. We will contact you shortly.`,
    returned: (n) => `We have received the returned items of order #${n}.`,
    refunded: (n) => `The refund for order #${n} has been processed.`,
    cancelled: (n) => `Your order #${n} has been cancelled. Message us if you have any questions.`,
    courier: 'Courier',
    tracking: 'Tracking number'
  },
  banglish: {
    confirmed: (n) => `Apnar order #${n} confirm kora hoyeche. Pathanor shomoy apnake jananor hobe.`,
    processing: (n) => `Apnar order #${n} prepare kora hocche.`,
    shipped: (n) => `Apnar order #${n} pathano hoyeche.`,
    delivered: (n) => `Apnar order #${n} deliver kora hoyeche. Amader shathe kenakatar jonno dhonnobad!`,
    return_requested: (n) => `Order #${n} er return request peyechi. Amra khub shighroi jogajog korbo.`,
    returned: (n) => `Order #${n} er return kora product peyechi.`,
    refunded: (n) => `Order #${n} er refund process kora hoyeche.`,
    cancelled: (n) => `Apnar order #${n} batil kora hoyeche. Kono proshno thakle message korun.`,
    courier: 'Courier',
    tracking: 'Tracking number'
  },
  bangla: {
    confirmed: (n) => `আপনার অর্ডার #${n} কনফার্ম হয়েছে। পাঠানোর সময় আপনাকে জানানো হবে।`,
    processing: (n) => `আপনার অর্ডার #${n} প্রস্তুত করা হচ্ছে।`,
    shipped: (n) => `আপনার অর্ডার #${n} পাঠানো হয়েছে।`,
    delivered: (n) => `আপনার অর্ডার #${n} ডেলিভারি হয়েছে। আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ!`,
    return_requested: (n) => `অর্ডার #${n} এর রিটার্ন অনুরোধ পেয়েছি। খুব শীঘ্রই আমরা যোগাযোগ করব।`,
    returned: (n) => `অর্ডার #${n} এর ফেরত পণ্য আমরা পেয়েছি।`,
    refunded: (n) => `অর্ডার #${n} এর রিফান্ড প্রক্রিয়া করা হয়েছে।`,
    cancelled: (n) => `আপনার অর্ডার #${n} বাতিল করা হয়েছে। কোনো প্রশ্ন থাকলে মেসেজ করুন।`,
    courier: 'কুরিয়ার',
    tracking: 'ট্র্যাকিং নম্বর'
  }
};

// The text for an order's current status, or null when there is nothing to say
// ("new" is the order the customer just placed).
export function statusMessage(order, language = 'english', businessName = '') {
  const words = WORDS[language] || WORDS.english;
  const line = words[order.status];
  if (typeof line !== 'function') return null;
  const lines = [line(order.number)];
  if (order.status === 'shipped') {
    if (order.courier) lines.push(`${words.courier}: ${order.courier}`);
    if (order.tracking) lines.push(`${words.tracking}: ${order.tracking}`);
  }
  if (businessName) lines.push(`— ${businessName}`);
  return lines.join('\n');
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Sending timed out')), SEND_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Resolves to { state: 'sent' } or { state: 'skipped' | 'failed', reason }.
// reason: no-order, no-message, no-chat, not-connected, window-closed, failed.
export async function notifyCustomer(orderId) {
  const order = getOrder(orderId);
  if (!order) return { state: 'skipped', reason: 'no-order' };
  const contact = getContact(order.contactId);
  const adapter = adapterFor(order.contactId);
  if (!contact || !adapter) return { state: 'skipped', reason: 'no-chat' };
  const lastIncoming = getRecentConversation(order.contactId, 10).reverse().find((m) => m.direction === 'in');
  const language = lastIncoming ? detectLanguageHint(lastIncoming.body) : 'english';
  const text = statusMessage(order, language, accountProfile().business?.name || '');
  if (!text) return { state: 'skipped', reason: 'no-message' };
  if (!adapter.isConnected()) return { state: 'skipped', reason: 'not-connected' };
  // Messenger and Instagram only allow a message within a day of the customer's last one.
  if ((platformOf(order.contactId) === 'messenger' || platformOf(order.contactId) === 'instagram') && !windowOpen(order.contactId)) {
    return { state: 'skipped', reason: 'window-closed' };
  }
  try {
    await withTimeout(adapter.sendAsOwner(order.contactId, text));
  } catch (err) {
    logger.warn({ err: err?.message || err, orderId: order.id }, 'Could not tell the customer about their order');
    return { state: 'failed', reason: 'failed' };
  }
  // 'replied' keeps it in the history, so the AI knows what the customer was told.
  logMessage({ contactId: order.contactId, contactName: contact.name, direction: 'out', body: text, status: 'replied' });
  emitMessage({ contactId: order.contactId, contactName: contact.name, direction: 'out', body: text, status: 'replied' });
  return { state: 'sent' };
}
