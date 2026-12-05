// Invoices a business makes by hand or from a chat order, and the text that is
// sent to the customer in their own chat.
import { getDb, getSetting, setSetting, getContact } from './db.js';
import { accountProfile } from './account.js';
import { getOrder, getOrderSettings } from './orders.js';
import { money } from './productSearch.js';
import { latinDigits, CatalogError } from './sheetParse.js';

const MAX_ITEMS = 20;
const PREFIX_RE = /^[A-Za-z0-9#_\/-]{0,10}$/;
const DEFAULTS = { prefix: 'INV', footer: '', terms: '', pdf: true };

const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

function amount(v, label) {
  const n = Number(latinDigits(v === '' || v === undefined || v === null ? 0 : v));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) throw new CatalogError(`${label} must be a number.`);
  return Math.round(n * 100) / 100;
}

export const getInvoiceSettings = () => ({ ...DEFAULTS, ...(getSetting('invoiceSettings', null) || {}) });

export function saveInvoiceSettings(input = {}) {
  const next = getInvoiceSettings();
  if (input.prefix !== undefined) {
    const prefix = String(input.prefix).trim();
    if (!PREFIX_RE.test(prefix)) throw new CatalogError('The invoice prefix can use letters, numbers, - _ / # (up to 10).');
    next.prefix = prefix;
  }
  if (input.footer !== undefined) next.footer = text(input.footer, 300);
  if (input.terms !== undefined) next.terms = text(input.terms, 600);
  if (typeof input.pdf === 'boolean') next.pdf = input.pdf;
  setSetting('invoiceSettings', next);
  return next;
}

export function totals(items, discount, delivery) {
  const subtotal = Math.round(items.reduce((t, i) => t + i.rate * i.quantity, 0) * 100) / 100;
  return { subtotal, total: Math.max(0, Math.round((subtotal - discount + delivery) * 100) / 100) };
}

const toInvoice = (r) => {
  if (!r) return null;
  const data = JSON.parse(r.data);
  return { id: r.id, number: r.number, contactId: r.contact_id, createdAt: r.created_at, sentAt: r.sent_at, ...data };
};

export const getInvoice = (id) => toInvoice(getDb().prepare('SELECT * FROM invoices WHERE id = ?').get(id));
export const listInvoices = () => getDb().prepare('SELECT * FROM invoices ORDER BY id DESC LIMIT 100').all().map(toInvoice);

export function createInvoice(input = {}) {
  const customer = { name: line(input.customer?.name, 80), phone: line(input.customer?.phone, 30), address: line(input.customer?.address, 200) };
  if (!customer.name) throw new CatalogError('Customer name is required.');
  const list = Array.isArray(input.items) ? input.items : [];
  if (!list.length || list.length > MAX_ITEMS) throw new CatalogError('Add 1 to 20 items.');
  const items = list.map((i) => {
    const name = line(i?.name, 150);
    const quantity = amount(i?.quantity, 'Quantity');
    if (!name || !quantity) throw new CatalogError('Every item needs a name and a quantity.');
    return { name, quantity, rate: amount(i?.rate, 'Rate') };
  });
  const discount = amount(input.discount, 'Discount');
  const delivery = amount(input.delivery, 'Delivery charge');
  const contactId = input.contactId && getContact(String(input.contactId)) ? String(input.contactId) : '';
  const data = { customer, items, discount, delivery, ...totals(items, discount, delivery), note: text(input.note, 300) };

  const db = getDb();
  const id = db.transaction(() => {
    const made = db.prepare('INSERT INTO invoices (contact_id, data) VALUES (?, ?)').run(contactId, JSON.stringify(data)).lastInsertRowid;
    const { prefix } = getInvoiceSettings();
    db.prepare('UPDATE invoices SET number = ? WHERE id = ?').run(`${prefix ? `${prefix}-` : ''}${1000 + Number(made)}`, made);
    return made;
  })();
  return getInvoice(id);
}

export function deleteInvoice(id) {
  if (!getDb().prepare('DELETE FROM invoices WHERE id = ?').run(id).changes) throw new CatalogError('Invoice not found.', 404);
}

// The form, filled from an order the assistant took.
export function draftFromOrder(orderId) {
  const order = getOrder(orderId);
  if (!order) throw new CatalogError('Order not found.', 404);
  const value = (key) => order.fields.find((f) => f.key === key)?.value || '';
  return {
    contactId: order.contactId,
    customer: { name: value('name') || order.contactName, phone: value('phone'), address: value('address') },
    items: order.items.map((i) => ({ name: i.name, quantity: i.quantity, rate: i.unitPrice ?? '' })),
    delivery: order.delivery ?? ''
  };
}

const WORDS = {
  english: { invoice: 'Invoice', subtotal: 'Subtotal', discount: 'Discount', delivery: 'Delivery', total: 'Total' },
  bangla: { invoice: 'ইনভয়েস', subtotal: 'সাবটোটাল', discount: 'ছাড়', delivery: 'ডেলিভারি চার্জ', total: 'সর্বমোট' }
};

export function invoiceText(invoice, settings = getInvoiceSettings(), business = accountProfile().business, language = 'english') {
  const c = invoice.customer;
  const w = WORDS[language] || WORDS.english;
  return [
    `*${business?.name || w.invoice}*`,
    `${w.invoice} ${invoice.number} · ${invoice.createdAt.slice(0, 10)}`,
    [c.name, c.phone, c.address].filter(Boolean).join(', '),
    '',
    ...invoice.items.map((i) => `${i.name} × ${i.quantity} = ${money(i.rate * i.quantity)}`),
    '',
    `${w.subtotal}: ${money(invoice.subtotal)}`,
    invoice.discount ? `${w.discount}: -${money(invoice.discount)}` : null,
    invoice.delivery ? `${w.delivery}: ${money(invoice.delivery)}` : null,
    `*${w.total}: ${money(invoice.total)}*`,
    invoice.note || null,
    settings.footer || null,
    settings.terms || null
  ]
    .filter((l) => l !== null)
    .join('\n');
}

export const invoiceCaption = (invoice, language = 'english') => {
  const w = WORDS[language] || WORDS.english;
  return `${w.invoice} ${invoice.number} · ${w.total}: ${money(invoice.total)}`;
};

export async function sendInvoice(id, contactId, send) {
  const invoice = getInvoice(id);
  if (!invoice) throw new CatalogError('Invoice not found.', 404);
  const to = String(contactId || invoice.contactId || '');
  if (!to || !getContact(to)) throw new CatalogError('Choose which chat to send it to.');
  const result = await send(to, invoiceText(invoice), invoice);
  if (!result.ok) throw new CatalogError(result.error, result.status);
  getDb().prepare("UPDATE invoices SET contact_id = ?, sent_at = datetime('now') WHERE id = ?").run(to, id);
  return getInvoice(id);
}

const markSent = (id, contactId) => getDb().prepare("UPDATE invoices SET contact_id = ?, sent_at = datetime('now') WHERE id = ?").run(contactId, id);

// Right after the assistant takes an order. Nothing is sent when a price is
// still to be confirmed: a wrong total is worse than no invoice.
export async function autoInvoice(orderId, { contactId, language, deliver }) {
  const order = getOrder(orderId);
  if (!order || order.total === null || !getOrderSettings().autoInvoice) return null;
  const invoice = createInvoice({ ...draftFromOrder(orderId), contactId });
  const text = invoiceText(invoice, getInvoiceSettings(), accountProfile().business, language);
  await deliver(text, invoice);
  markSent(invoice.id, contactId);
  return invoice;
}
