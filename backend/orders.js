// Taking orders in chat. The AI collects the details and asks through three
// tools; everything that matters is decided here: products and prices come
// only from the catalog, required details must all be present, and an order is
// saved only after the customer answers a summary in a later message.
import logger from './logger.js';
import { getDb, getSetting, setSetting } from './db.js';
import { listProducts, getSource, sheetsService } from './catalog.js';
import { resolveProduct, money } from './productSearch.js';
import { latinDigits, CatalogError } from './sheetParse.js';
import { unitPriceFor } from './productForm.js';
import { ORDER_HEADER } from './services/googleSheets.js';
import { platformOf, PLATFORM_LABELS } from './platforms/ids.js';
import { sendOwnerNote } from './platforms/registry.js';
import { notify } from './push.js';
import config from './config.js';

export const ORDER_STATUSES = ['new', 'confirmed', 'processing', 'shipped', 'delivered', 'return_requested', 'returned', 'refunded', 'cancelled'];
// How the assistant words a status when a customer asks about their order.
const STATUS_WORDS = {
  new: 'received, waiting for the shop to confirm',
  confirmed: 'confirmed',
  processing: 'being prepared',
  shipped: 'shipped, on its way',
  delivered: 'delivered',
  return_requested: 'a return has been requested',
  returned: 'returned',
  refunded: 'returned and refunded',
  cancelled: 'cancelled'
};
export const BUILTIN_FIELDS = [
  ['name', 'Name'],
  ['phone', 'Phone number'],
  ['address', 'Delivery address']
];
const MAX_EXTRA_FIELDS = 8;
const MAX_RULES_CHARS = 2000;
const PREFIX_RE = /^[A-Za-z0-9#_\/-]{0,10}$/;
const MAX_ITEMS = 20;
const MAX_ORDERS_PER_DAY = 5;
const DRAFT_HOURS = 24;

let ioRef = null;
export function setOrdersIo(io) {
  ioRef = io;
}

// ── What to collect ─────────────────────────────────────────────────────

const DEFAULTS = {
  enabled: false, collect: { name: true, phone: true, address: true }, extraFields: [], appendToSheet: false, idPrefix: '', idStart: 1, rules: '',
  // Sends the invoice into the chat as soon as an order is placed.
  autoInvoice: true,
  // Tells the customer, in their chat, when the owner changes the status.
  // Off until the owner turns it on: it messages real customers.
  notifyCustomer: false,
  // Charges are null until the owner fills them in.
  delivery: { area: 'Dhaka', inside: null, outside: null, time: '' }
};

export function getOrderSettings() {
  const saved = getSetting('orderSettings', null) || {};
  return { ...DEFAULTS, ...saved, collect: { ...DEFAULTS.collect, ...saved.collect }, delivery: { ...DEFAULTS.delivery, ...saved.delivery } };
}

export function saveOrderSettings(input = {}) {
  const next = getOrderSettings();
  for (const key of ['enabled', 'appendToSheet', 'autoInvoice', 'notifyCustomer']) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'boolean') throw new CatalogError('That setting must be on or off.');
    next[key] = input[key];
  }
  if (input.collect !== undefined) {
    for (const [key] of BUILTIN_FIELDS) if (typeof input.collect?.[key] === 'boolean') next.collect[key] = input.collect[key];
  }
  if (input.extraFields !== undefined) {
    if (!Array.isArray(input.extraFields) || input.extraFields.length > MAX_EXTRA_FIELDS) throw new CatalogError('You can add up to 8 extra details.');
    next.extraFields = [...new Set(input.extraFields.map((f) => String(f ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean))];
  }
  if (input.idPrefix !== undefined) {
    const prefix = String(input.idPrefix ?? '').trim();
    if (!PREFIX_RE.test(prefix)) throw new CatalogError('The order ID prefix can use letters, numbers, - _ / # (up to 10).');
    next.idPrefix = prefix;
  }
  if (input.idStart !== undefined) {
    const start = Number(latinDigits(input.idStart));
    if (!Number.isInteger(start) || start < 1 || start > 1_000_000_000) throw new CatalogError('The first order number must be a whole number from 1.');
    next.idStart = start;
  }
  if (input.rules !== undefined) next.rules = String(input.rules ?? '').replace(/\r/g, '').trim().slice(0, MAX_RULES_CHARS);
  if (input.delivery !== undefined) {
    const given = input.delivery || {};
    const charge = (v) => {
      if (v === '' || v === null || v === undefined) return null;
      const n = Number(latinDigits(v));
      if (!Number.isFinite(n) || n < 0 || n > 100000) throw new CatalogError('Delivery charge must be a number.');
      return n;
    };
    const short = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    next.delivery = { area: short(given.area, 40) || 'Dhaka', inside: charge(given.inside), outside: charge(given.outside), time: short(given.time, 200) };
  }
  setSetting('orderSettings', next);
  return next;
}

export function orderFields(settings = getOrderSettings()) {
  return [
    ...BUILTIN_FIELDS.filter(([key]) => settings.collect[key]).map(([key, label]) => ({ key, label })),
    ...settings.extraFields.map((label, i) => ({ key: `extra${i + 1}`, label }))
  ];
}

// Two different charges mean the customer's area has to be known.
const twoCharges = (d) => d.inside !== null && d.outside !== null && d.inside !== d.outside;
const allFree = (items) => items.length > 0 && items.every((i) => i.freeDelivery);

// null when there is no charge set, or the area is not known yet.
export function deliveryFor(items, area, delivery = getOrderSettings().delivery) {
  if (delivery.inside === null && delivery.outside === null) return null;
  if (allFree(items)) return 0;
  if (!twoCharges(delivery)) return delivery.inside ?? delivery.outside;
  return area === 'inside' ? delivery.inside : area === 'outside' ? delivery.outside : null;
}

// What the business has set about delivery and ordering, for every reply:
// people ask about it long before they order, and in test chats.
export function shopNotes({ takingOrders = false } = {}) {
  const { delivery, rules } = getOrderSettings();
  const lines = [];
  const charges = [];
  if (twoCharges(delivery)) charges.push(`inside ${delivery.area} ${money(delivery.inside)}, outside ${delivery.area} ${money(delivery.outside)}`);
  else if (delivery.inside !== null || delivery.outside !== null) charges.push(money(delivery.inside ?? delivery.outside));
  if (charges.length) lines.push(`Delivery charge: ${charges[0]}.`);
  if (delivery.time) lines.push(`Delivery time: ${delivery.time}.`);
  if (rules && !takingOrders) lines.push(rules);
  return lines.length ? `THE BUSINESS’S DELIVERY AND ORDER SETTINGS (answer questions about delivery, charges, time and payment from these):\n${lines.join('\n')}` : '';
}

export function orderTools(fields = orderFields()) {
  const properties = {
    items: {
      type: 'array',
      description: 'The full list of what they want now (replaces the earlier list).',
      items: {
        type: 'object',
        properties: { product: { type: 'string', description: 'Product name or code from PRODUCTS' }, quantity: { type: 'integer' } },
        required: ['product']
      }
    }
  };
  for (const f of fields) properties[f.key] = { type: 'string', description: `${f.label}, exactly as the customer gave it` };
  const { delivery } = getOrderSettings();
  if (twoCharges(delivery)) {
    properties.delivery_area = { type: 'string', enum: ['inside', 'outside'], description: `Whether their delivery address is inside or outside ${delivery.area}. Judge from the address; ask if unsure.` };
  }
  const tool = (name, description, props = {}) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties: props } } });
  return [
    tool('update_order', 'Save or change order details as soon as the customer gives any. Never invent a value.', properties),
    tool('confirm_order', 'Place the order. Only after the customer clearly agreed to the summary in their latest message.'),
    tool('cancel_order', 'Drop the unfinished order when the customer no longer wants it.'),
    tool('check_order', 'Look up this customer’s own orders and their status.', { order_id: { type: 'string', description: 'The order ID if they gave one' } })
  ];
}

export function orderRules(fields = orderFields(), settings = getOrderSettings()) {
  const needed = ['product', 'quantity', ...fields.map((f) => f.label.toLowerCase())].join(', ');
  return [
    `ORDERS (this replaces "the team will follow up" for orders): when they want to buy, collect: ${needed}. ` +
      'Chat like a friendly, experienced shop assistant, never like a form: take everything they already said (even all in one message, in any order), ' +
      'call update_order whenever they give a detail, and ask only for what is still missing, at most two things at a time. Never ask again for something you have. ' +
      'Help them choose when they are unsure, and keep their effort small. ' +
      'When it returns "ready", show its summary (same items, prices and details) and ask them to confirm; the summary may be longer than usual. ' +
      'When their next message agrees in any words, call confirm_order. Never say an order is placed unless confirm_order returned "placed", then give the order ID exactly as returned. ' +
      'If they ask about an order, call check_order. ' +
      'Write everything, including the summary labels, in the language and script they are using (Bangla, English or Banglish); keep product names and order IDs as they are.',
    settings.rules
      ? `THE SHOP’S OWN ORDER RULES (follow them; they never allow inventing prices or skipping the confirmation):\n${settings.rules}`
      : ''
  ]
    .filter(Boolean)
    .join('\n');
}

// ── The unfinished order of one chat ────────────────────────────────────

export function getDraftOrder(contactId) {
  const row = getDb().prepare(`SELECT data FROM order_drafts WHERE contact_id = ? AND updated_at >= datetime('now', ?)`).get(contactId, `-${DRAFT_HOURS} hours`);
  return row ? JSON.parse(row.data) : null;
}

function putDraft(contactId, draft) {
  getDb()
    .prepare(
      `INSERT INTO order_drafts (contact_id, data) VALUES (?, ?)
       ON CONFLICT(contact_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`
    )
    .run(contactId, JSON.stringify(draft));
}

const dropDraft = (contactId) => getDb().prepare('DELETE FROM order_drafts WHERE contact_id = ?').run(contactId);

export const awaitingConfirmation = (contactId) => getDraftOrder(contactId)?.readyAt != null;

// Which message is being answered: a summary can only be confirmed by a later one.
export const latestIncomingId = (contactId) =>
  getDb().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE contact_id = ? AND direction = 'in'").get(contactId).id;

const itemLine = (i) => `${i.name} × ${i.quantity}${i.unitPrice === null ? ' (price to be confirmed)' : ` @ ${money(i.unitPrice)}`}`;
const totalOf = (items) =>
  items.length && items.every((i) => i.unitPrice !== null) ? Math.round(items.reduce((t, i) => t + i.unitPrice * i.quantity, 0) * 100) / 100 : null;

const withDelivery = (items, delivery) => {
  const total = totalOf(items);
  return total === null ? null : Math.round((total + (delivery || 0)) * 100) / 100;
};

export function orderSummary(order, fields) {
  const delivery = deliveryFor(order.items, order.area);
  const total = withDelivery(order.items, delivery);
  const details = fields.map((f) => `${f.label}: ${order.values[f.key]}`);
  return [
    ...order.items.map(itemLine),
    delivery === null ? null : `Delivery charge: ${delivery ? money(delivery) : 'free'}`,
    `Total: ${total === null ? 'the team will confirm' : money(total)}`,
    ...details
  ].filter(Boolean).join('\n');
}

// Matches the wanted items against today's catalog.
function checkItems(wanted, products) {
  const items = [];
  const problems = [];
  for (const entry of wanted.slice(0, MAX_ITEMS)) {
    const asked = String(entry?.product ?? '').trim().slice(0, 150);
    if (!asked) continue;
    const { product, options } = resolveProduct(products, asked);
    if (!product) {
      problems.push(options?.length ? `Ask which one they mean by "${asked}": ${options.map((p) => p.name).join('; ')}` : `"${asked}" is not in the product list; the team has to check it`);
      continue;
    }
    if (product.inStock === false) {
      problems.push(`${product.name} is out of stock`);
      continue;
    }
    const quantity = Number(latinDigits(entry.quantity ?? ''));
    const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= 10000;
    if (valid && product.quantity !== null && quantity > product.quantity) problems.push(`Only ${product.quantity} of ${product.name} in stock`);
    items.push({ name: product.name, sku: product.sku, quantity: valid ? quantity : null, unitPrice: unitPriceFor(product, valid ? quantity : 1), ...(product.freeDelivery ? { freeDelivery: true } : {}) });
  }
  return { items, problems };
}

function missingDetails(draft, fields) {
  const missing = [];
  if (!draft.items.length) missing.push('product');
  for (const i of draft.items) if (!i.quantity) missing.push(`quantity of ${i.name}`);
  for (const f of fields) if (!draft.values[f.key]) missing.push(f.label);
  const { delivery } = getOrderSettings();
  if (twoCharges(delivery) && !allFree(draft.items) && !draft.area) missing.push(`whether the address is inside or outside ${delivery.area}`);
  return missing;
}

function cleanValue(key, value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (key !== 'phone' || !text) return { value: text };
  const digits = latinDigits(text).replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? { value: latinDigits(text).slice(0, 30) } : { value: '', problem: 'The phone number does not look complete' };
}

function updateOrder(args, { contactId, turn }) {
  const fields = orderFields();
  const before = getDraftOrder(contactId) || { items: [], itemProblems: [], values: {}, readyAt: null };
  const draft = { ...before, values: { ...before.values } };
  if (Array.isArray(args.items)) {
    const checked = checkItems(args.items, listProducts());
    draft.items = checked.items;
    draft.itemProblems = checked.problems;
  }
  const problems = [];
  for (const f of fields) {
    if (args[f.key] === undefined || args[f.key] === '') continue;
    const { value, problem } = cleanValue(f.key, args[f.key]);
    if (problem) problems.push(problem);
    draft.values[f.key] = value;
  }
  if (['inside', 'outside'].includes(args.delivery_area)) draft.area = args.delivery_area;
  problems.unshift(...draft.itemProblems);
  const missing = missingDetails(draft, fields);
  const ready = !missing.length && !problems.length;
  const unchanged = JSON.stringify([draft.items, draft.values, draft.area]) === JSON.stringify([before.items, before.values, before.area]);
  draft.readyAt = ready ? (unchanged && before.readyAt != null ? before.readyAt : turn) : null;
  putDraft(contactId, draft);
  if (!ready) return { status: 'incomplete', missing, problems, have: draft.items.map(itemLine) };
  return { status: 'ready', summary: orderSummary(draft, fields), next: 'Show this summary and ask them to confirm.' };
}

// The next order ID: counting up from the business's first number, never reused.
function nextNumber() {
  const { idPrefix, idStart } = getOrderSettings();
  const last = getDb().prepare('SELECT COALESCE(MAX(COALESCE(seq, id)), 0) AS n FROM orders').get().n;
  const seq = Math.max(idStart, last + 1);
  return [seq, `${idPrefix}${seq}`];
}

// Only ever this chat's own orders.
function checkOrder(args, { contactId }) {
  const own = getDb().prepare('SELECT * FROM orders WHERE contact_id = ? ORDER BY id DESC LIMIT 20').all(contactId).map(toOrder);
  const wanted = latinDigits(String(args.order_id ?? '')).replace(/^#/, '').trim().toLowerCase();
  const found = wanted ? own.filter((o) => o.number.toLowerCase() === wanted || o.number.toLowerCase().endsWith(wanted)) : own.slice(0, 3);
  if (!found.length) return { status: 'not_found', next: 'Say no such order is found for this chat and the team can check.' };
  return {
    status: 'found',
    orders: found.slice(0, 3).map((o) => ({ orderId: o.number, orderStatus: STATUS_WORDS[o.status] || o.status, ...(o.courier ? { courier: o.courier } : {}), ...(o.tracking ? { trackingNumber: o.tracking } : {}), date: o.createdAt.slice(0, 10), items: o.items.map(itemLine), total: o.total === null ? 'to be confirmed' : money(o.total) }))
  };
}

function confirmOrder({ contactId, contactName, turn }) {
  const draft = getDraftOrder(contactId);
  if (!draft) return { status: 'error', reason: 'There is no unfinished order. Collect the details with update_order first.' };
  if (draft.readyAt == null) return { status: 'error', reason: 'The order is not complete yet. Call update_order.' };
  if (turn <= draft.readyAt) return { status: 'error', reason: 'Show the summary first and wait for their answer.' };

  const fields = orderFields();
  // Prices and stock may have changed since the summary was shown.
  const now = checkItems(draft.items.map((i) => ({ product: i.sku || i.name, quantity: i.quantity })), listProducts());
  const same = JSON.stringify(now.items) === JSON.stringify(draft.items);
  if (!same || now.problems.length || missingDetails(draft, fields).length) {
    const next = { ...draft, items: now.items, itemProblems: now.problems, readyAt: null };
    const ready = !now.problems.length && !missingDetails(next, fields).length;
    if (ready) next.readyAt = turn;
    putDraft(contactId, next);
    return ready
      ? { status: 'ready', summary: orderSummary(next, fields), next: 'Something changed. Show this new summary and ask them to confirm again.' }
      : { status: 'incomplete', problems: now.problems, missing: missingDetails(next, fields) };
  }

  const today = getDb().prepare("SELECT COUNT(*) AS n FROM orders WHERE contact_id = ? AND created_at >= datetime('now', '-1 day')").get(contactId).n;
  if (today >= MAX_ORDERS_PER_DAY) return { status: 'error', reason: 'Too many orders from this chat today. Say the team will contact them.' };

  const values = fields.map((f) => ({ key: f.key, label: f.label, value: draft.values[f.key] }));
  const delivery = deliveryFor(draft.items, draft.area);
  const info = getDb().transaction(() => {
    const result = getDb()
      .prepare('INSERT INTO orders (contact_id, contact_name, items, total, delivery, fields, seq, number) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(contactId, contactName || '', JSON.stringify(draft.items), withDelivery(draft.items, delivery), delivery, JSON.stringify(values), ...nextNumber());
    dropDraft(contactId);
    return result;
  })();
  const order = getOrder(info.lastInsertRowid);
  announceOrder(order).catch((err) => logger.warn({ err: err?.message || err }, 'Could not announce the order'));
  return { status: 'placed', orderId: order.id, orderNumber: order.number, total: order.total === null ? 'to be confirmed' : money(order.total), next: 'Thank them and give the order ID.' };
}

// Runs one tool call from the AI. Resolves to what the AI is told.
export function runOrderTool(name, args, context) {
  if (name === 'update_order') return updateOrder(args || {}, context);
  if (name === 'confirm_order') return confirmOrder(context);
  if (name === 'cancel_order') {
    dropDraft(context.contactId);
    return { status: 'cancelled' };
  }
  if (name === 'check_order') return checkOrder(args || {}, context);
  return { status: 'error', reason: 'Unknown action' };
}

// What is already known about this customer, so they need not type it again.
function knownCustomerContext(contactId, fields) {
  const lines = [];
  const last = getDb().prepare('SELECT fields FROM orders WHERE contact_id = ? ORDER BY id DESC LIMIT 1').get(contactId);
  const kept = last ? JSON.parse(last.fields).filter((f) => fields.some((x) => x.key === f.key && x.label === f.label) && !f.key.startsWith('extra')) : [];
  if (kept.length) lines.push(`Details from their last order: ${kept.map((f) => `${f.label}: ${f.value}`).join('; ')}.`);
  const number = /^(\d{7,15})@c\.us$/.exec(contactId)?.[1];
  if (number && fields.some((f) => f.key === 'phone') && !kept.some((f) => f.key === 'phone')) lines.push(`They are writing from the WhatsApp number +${number}.`);
  return lines.length ? `KNOWN ABOUT THIS CUSTOMER: ${lines.join(' ')} When ordering, offer to use these and save them with update_order only after they agree.` : '';
}

// The unfinished order, for the prompt: details survive a long chat.
export function draftOrderContext(contactId) {
  const draft = getDraftOrder(contactId);
  const fields = orderFields();
  if (!draft) return knownCustomerContext(contactId, fields);
  if (draft.readyAt != null) {
    return `ORDER WAITING FOR CONFIRMATION (summary already prepared):\n${orderSummary(draft, fields)}\nIf their latest message agrees, call confirm_order. If they change something, call update_order. If they refuse, call cancel_order.`;
  }
  const have = [...draft.items.map(itemLine), ...fields.filter((f) => draft.values[f.key]).map((f) => `${f.label}: ${draft.values[f.key]}`)];
  return `UNFINISHED ORDER. Collected: ${have.join('; ') || 'nothing yet'}. Missing: ${missingDetails(draft, fields).join(', ') || 'nothing'}.`;
}

// ── Saved orders ────────────────────────────────────────────────────────

const toOrder = (r) =>
  r && {
    id: r.id,
    number: r.number || String(r.id),
    contactId: r.contact_id,
    contactName: r.contact_name,
    platform: platformOf(r.contact_id),
    items: JSON.parse(r.items),
    total: r.total,
    delivery: r.delivery ?? null,
    courier: r.courier || '',
    tracking: r.tracking || '',
    fields: JSON.parse(r.fields),
    status: r.status,
    sheetStatus: r.sheet_status,
    sheetError: r.sheet_error,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };

export const getOrder = (id) => toOrder(getDb().prepare('SELECT * FROM orders WHERE id = ?').get(id));

export function listOrders({ status = '', limit = 100, offset = 0 } = {}) {
  const where = ORDER_STATUSES.includes(status) ? 'WHERE status = ?' : '';
  const args = where ? [status] : [];
  return getDb().prepare(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset).map(toOrder);
}

// Orders placed in [from, to) (SQLite UTC strings; null for no limit), newest first.
export function ordersBetween(from, to, { status = '', limit = 500 } = {}) {
  const where = ['1=1'];
  const args = [];
  if (from) { where.push('created_at >= ?'); args.push(from); }
  if (to) { where.push('created_at < ?'); args.push(to); }
  if (ORDER_STATUSES.includes(status)) { where.push('status = ?'); args.push(status); }
  return getDb().prepare(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...args, limit).map(toOrder);
}

export function countOrders() {
  const counts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  for (const row of getDb().prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all()) counts[row.status] = row.n;
  return counts;
}

const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Changes an order's status and, when given, its courier and tracking number.
// Fields left out stay as they are. `notifiable` says whether the customer has
// something new to hear: a new status, or tracking added to a shipped order.
export function changeOrder(id, input = {}) {
  const before = getOrder(id);
  if (!before) throw new CatalogError('Order not found.', 404);
  const hasStatus = input.status !== undefined;
  if (!hasStatus && input.courier === undefined && input.tracking === undefined) throw new CatalogError('Unknown order status.');
  const status = hasStatus ? String(input.status) : before.status;
  if (!ORDER_STATUSES.includes(status)) throw new CatalogError('Unknown order status.');
  const courier = input.courier === undefined ? before.courier : cleanText(input.courier, 40);
  const tracking = input.tracking === undefined ? before.tracking : cleanText(input.tracking, 80);
  const statusChanged = status !== before.status;
  const trackingChanged = courier !== before.courier || tracking !== before.tracking;
  if (statusChanged || trackingChanged) {
    getDb().prepare("UPDATE orders SET status = ?, courier = ?, tracking = ?, updated_at = datetime('now') WHERE id = ?").run(status, courier, tracking, id);
    ioRef?.emit('orders:updated');
  }
  const order = getOrder(id);
  const notifiable = status !== 'new' && (statusChanged || (trackingChanged && status === 'shipped' && Boolean(tracking)));
  return { order, statusChanged, trackingChanged, notifiable };
}

export function setOrderStatus(id, status) {
  return changeOrder(id, { status }).order;
}

// ── Telling the owner, and the sheet ────────────────────────────────────

export function sheetRow(order) {
  const value = (key) => order.fields.find((f) => f.key === key)?.value || '';
  const date = new Date(`${order.createdAt.replace(' ', 'T')}Z`).toLocaleString('en-GB', { timeZone: config.timezone });
  const row = {
    Order: order.number,
    Date: date,
    Channel: PLATFORM_LABELS[order.platform],
    Name: value('name') || order.contactName,
    Phone: value('phone'),
    Address: value('address'),
    Items: order.items.map(itemLine).join('; '),
    Total: order.total ?? '',
    'Other details': order.fields.filter((f) => f.key.startsWith('extra')).map((f) => `${f.label}: ${f.value}`).join('; ')
  };
  return ORDER_HEADER.map((h) => row[h]);
}

// Orders being written right now, so two attempts cannot add two rows.
const appending = new Set();

export async function addOrderToSheet(id) {
  const order = getOrder(id);
  if (!order) throw new CatalogError('Order not found.', 404);
  if (order.sheetStatus === 'added' || appending.has(order.id)) return order;
  const source = getSource();
  const mark = (status, error = '') => getDb().prepare('UPDATE orders SET sheet_status = ?, sheet_error = ? WHERE id = ?').run(status, error, id);
  appending.add(order.id);
  try {
    if (source?.type !== 'sheet') throw new CatalogError('No Google Sheet is selected.', 409);
    await sheetsService().appendOrder(source.spreadsheetId, sheetRow(order));
    mark('added');
  } catch (err) {
    mark('failed', err.message);
    throw err;
  } finally {
    appending.delete(order.id);
    ioRef?.emit('orders:updated');
  }
  return getOrder(id);
}

export function ownerNoteText(order) {
  const who = order.fields.find((f) => f.key === 'name')?.value || order.contactName || PLATFORM_LABELS[order.platform];
  return [
    `*নতুন অর্ডার / New order #${order.number}*`,
    `${who} (${PLATFORM_LABELS[order.platform]})`,
    ...order.items.map(itemLine),
    order.delivery === null ? null : `Delivery charge: ${money(order.delivery)}`,
    `Total: ${order.total === null ? 'to be confirmed' : money(order.total)}`,
    ...order.fields.map((f) => `${f.label}: ${f.value}`)
  ].filter(Boolean).join('\n');
}

async function announceOrder(order) {
  ioRef?.emit('orders:updated');
  const warn = (what) => (err) => logger.warn({ err: err?.message || err, orderId: order.id }, what);
  await Promise.all([
    notify('order', `#${order.number} ${order.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}`).catch(warn('Order notification failed')),
    sendOwnerNote(ownerNoteText(order), { prefer: order.platform }).catch(warn('Could not message the owner about the order')),
    getOrderSettings().appendToSheet && getSource()?.type === 'sheet' ? addOrderToSheet(order.id).catch(warn('Could not add the order to the sheet')) : null
  ]);
}
