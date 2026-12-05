// Finding the products a customer is talking about, and writing them for the
// AI prompt. Only a few matching rows are sent with a reply, never the whole
// list. Pure (tests/catalog.test.mjs).
import { latinDigits } from './sheetParse.js';
import { unitPriceFor } from './productForm.js';

export const MAX_MATCHES = 8;

// Words that say how someone asks, not what they ask about.
const STOP = new Set(
  (
    'a an the is are am be of for to in on at and or me my i you your we it this that these those do does have has ' +
    'what which how much many price cost rate stock available availability order buy want need please plz hello hi ' +
    'can could would will with any some give send show tell about product products item items ' +
    'apnader tomader ache pawa paoa pabo service services collection list apnara ' +
    'photo photos pic picture image chobi dekhan dekhao dekhte ছবি ফটো দেখান দেখাও দেখতে ' +
    'আপনাদের তোমাদের পাওয়া পাবো সার্ভিস লিস্ট তালিকা পণ্য প্রোডাক্ট কালেকশন ' +
    'ami apni tumi amar apnar ki ache achhe ase nai nei dam daam koto kot taka tk lagbe chai nibo nite dibo din diben ' +
    'ta ti te er ekta akta ekti vai bhai apu ji hae ha na kono ar o eta ota seta kinbo korbo korte bolen bolun ' +
    'আমি আপনি আমার আপনার কি কী আছে নাই নেই দাম কত টাকা লাগবে চাই নিব নেব নিতে দিন দিবেন টা টি একটা একটি ভাই আপু জি হ্যাঁ না কোন কোনো আর ও এটা ওটা সেটা কিনব করব করতে বলেন বলুন অর্ডার স্টক'
  ).split(/\s+/)
);

export function normalizeText(text) {
  return latinDigits(String(text ?? '').normalize('NFC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

export const tokenize = (text) => normalizeText(text).split(' ').filter(Boolean);

// A rough sound key so "saree" finds "শাড়ি" and "panjabi" finds "পাঞ্জাবি":
// Bangla letters become Latin consonants, then vowels are dropped.
const BANGLA_SOUND = {
  ক: 'k', খ: 'k', গ: 'g', ঘ: 'g', ঙ: 'n', চ: 'c', ছ: 'c', জ: 'j', ঝ: 'j', ঞ: 'n', ট: 't', ঠ: 't', ড: 'd', ঢ: 'd', ণ: 'n',
  ত: 't', থ: 't', দ: 'd', ধ: 'd', ন: 'n', প: 'p', ফ: 'f', ব: 'b', ভ: 'b', ম: 'm', য: 'j', র: 'r', ল: 'l', শ: 's', ষ: 's',
  স: 's', হ: 'h', 'ৎ': 't', 'ং': 'n'
};

export function soundKey(token) {
  const decomposed = token.normalize('NFD');
  if (/[ঀ-৿]/.test(decomposed)) {
    // ড়, ঢ় and য় decompose to a base letter plus a dot (nukta).
    const folded = decomposed.replace(/[\u09a1\u09a2]\u09bc/g, '\u09b0').replace(/\u09af\u09bc/g, '');
    return [...folded].map((c) => BANGLA_SOUND[c] || '').join('').replace(/(.)\1+/g, '$1');
  }
  if (!/^[a-z]+$/.test(token)) return '';
  return token
    .replace(/sh/g, 's')
    .replace(/ch+/g, 'c')
    .replace(/ph/g, 'f')
    .replace(/([kgjtdb])h/g, '$1')
    .replace(/v/g, 'b')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/[aeiouyw]/g, '')
    .replace(/(.)\1+/g, '$1');
}

// 1 for the same word, less for a word with an ending ("শাড়িটার", "shirts"),
// a spelling slip or the same sound in the other script.
function wordScore(query, word) {
  if (query === word) return 1;
  const [short, long] = query.length <= word.length ? [query, word] : [word, query];
  if (short.length >= 3 && long.startsWith(short) && long.length - short.length <= 4) return 0.8;
  const a = soundKey(query);
  if (a.length >= 2 && a === soundKey(word)) return /^[a-z]+$/.test(query) === /^[a-z]+$/.test(word) ? 0.3 : 0.5;
  return 0;
}

function bestScore(query, words) {
  let best = 0;
  for (const word of words) {
    best = Math.max(best, wordScore(query, word));
    if (best === 1) break;
  }
  return best;
}

const FIELDS = [
  ['name', 3],
  ['sku', 3],
  ['category', 1.5],
  ['brand', 1.5],
  ['tags', 1.5],
  ['description', 0.7]
];

function indexed(products) {
  return products.map((product) => ({ product, words: Object.fromEntries(FIELDS.map(([f]) => [f, tokenize(product[f])])) }));
}

// `queries`: [{ text, weight }]. Earlier messages count less than the latest,
// so "eta koto?" still finds what was just discussed.
export function searchProducts(products, queries, limit = MAX_MATCHES) {
  const terms = new Map();
  for (const { text, weight = 1 } of queries) {
    for (const token of tokenize(text)) {
      if (STOP.has(token) || (token.length < 2 && !/\d/.test(token))) continue;
      terms.set(token, Math.max(terms.get(token) || 0, weight));
    }
  }
  if (!terms.size) return [];
  const scored = [];
  for (const { product, words } of indexed(products)) {
    let score = 0;
    for (const [term, weight] of terms) {
      let best = 0;
      // A bare number only counts when it is part of a name or code.
      for (const [field, value] of /^\d{1,2}$/.test(term) ? FIELDS.slice(0, 2) : FIELDS) best = Math.max(best, value * bestScore(term, words[field]));
      score += weight * best;
    }
    const sku = normalizeText(product.sku);
    if (sku && sku.length >= 3 && queries.some((q) => ` ${normalizeText(q.text)} `.includes(` ${sku} `))) score += 5;
    if (score >= 0.6) scored.push({ product, score });
  }
  if (!scored.length) return [];
  scored.sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name));
  const floor = scored[0].score * 0.3;
  return scored.filter((s) => s.score >= floor).slice(0, limit);
}

// Which one product does this name mean? { product } when clear, { options }
// when several fit, or {} when none does.
export function resolveProduct(products, wanted) {
  const text = normalizeText(wanted);
  if (!text) return {};
  const exact = products.filter((p) => normalizeText(p.sku) === text || normalizeText(p.name) === text);
  if (exact.length === 1) return { product: exact[0] };
  if (exact.length > 1) return { options: exact.slice(0, 5) };
  const matches = searchProducts(products, [{ text: wanted }], 5);
  if (!matches.length) return {};
  const asked = tokenize(wanted).filter((t) => !STOP.has(t));
  const covers = matches.filter(({ product }) => {
    const words = tokenize(`${product.name} ${product.sku}`);
    return asked.every((t) => bestScore(t, words) >= 0.5);
  });
  if (covers.length === 1) return { product: covers[0].product };
  return { options: (covers.length ? covers : matches).map((m) => m.product) };
}

const CATALOG_QUESTION =
  /(price ?list|menu|catalog(ue)?|what (do|are|all) (you|u) (sell|have|selling|offer)|what (products|items|services)|(your|all) (products|items|services|collection)|(product|item|service) ?list|ki ?ki (a+che|a+se|achhe|pawa|paoa|pabo|sell|bikri|product|service|item|nibo)|(product|item|service)s? ?(ki ?ki|gula|gulo|ki a+che|ki a+se)|ki (product|item|service)|কি ?কি (আছে|বিক্রি|পাওয়া|পাবো|পণ্য|প্রোডাক্ট|সার্ভিস)|কী ?কী (আছে|বিক্রি|পাওয়া|পাবো|পণ্য)|(পণ্য|প্রোডাক্ট|সার্ভিস) ?(তালিকা|লিস্ট|গুলো|কি ?কি)|দামের তালিকা|প্রাইস ?লিস্ট)/i;

export const asksForCatalog = (text) => CATALOG_QUESTION.test(String(text || ''));

export const CURRENCY_SYMBOLS = { BDT: '৳', USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'AED ', SAR: 'SAR ', MYR: 'RM ' };
// The shop's currency, set whenever the account profile is read (account.js).
let symbol = CURRENCY_SYMBOLS.BDT;
export function setMoneyCurrency(code) {
  symbol = CURRENCY_SYMBOLS[code] || CURRENCY_SYMBOLS.BDT;
}

export const money = (n) => `${symbol}${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export function priceLabel(product) {
  if (product.price !== null && product.price !== undefined) return money(product.price);
  return product.priceText || 'price not listed';
}

function stockLabel(p) {
  if (p.inStock === false) return 'OUT OF STOCK';
  if (p.quantity !== null && p.quantity !== undefined) return `in stock: ${p.quantity}`;
  if (p.inStock === true) return 'in stock';
  return p.stockText ? `availability: ${p.stockText}` : 'availability not listed';
}

export function productLine(p, { photos = false } = {}) {
  const parts = [p.name, priceLabel(p), stockLabel(p)];
  if (photos && p.images?.length) parts.push('has photo');
  if (p.sku) parts.push(`code ${p.sku}`);
  if (p.brand) parts.push(`brand ${p.brand}`);
  if (p.regularPrice > p.price) parts.push(`regular price ${money(p.regularPrice)}, offer price now`);
  for (const d of p.discounts || []) parts.push(`${d.minQty}+ pieces: ${money(unitPriceFor(p, d.minQty))} each`);
  if (p.freeDelivery) parts.push('FREE delivery on this product (charge nothing for delivering it)');
  if (p.description) parts.push(p.description.length > 120 ? `${p.description.slice(0, 120)}…` : p.description);
  return `- ${parts.join(' | ')}`;
}

const OVERVIEW_GROUPS = 10;
const OVERVIEW_ITEMS = 12;

// The whole list in a few lines: each kind with its price range and examples.
export function catalogOverview(products) {
  const groups = new Map();
  for (const p of products) {
    const key = p.category || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const shown = [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, OVERVIEW_GROUPS);
  const each = Math.max(2, Math.floor(OVERVIEW_ITEMS / shown.length));
  const lines = shown.map(([category, list]) => {
    const prices = list.map((p) => p.price).filter((n) => n !== null && n !== undefined);
    const range = prices.length ? `${money(Math.min(...prices))}${Math.max(...prices) > Math.min(...prices) ? `–${money(Math.max(...prices))}` : ''}` : '';
    const available = list.filter((p) => p.inStock !== false);
    const examples = (available.length ? available : list).slice(0, each).map((p) => `${p.name} ${priceLabel(p)}`);
    return `- ${category || (groups.size > 1 ? 'Other' : 'Products')} (${list.length}${range ? `, ${range}` : ''}): ${examples.join('; ')}`;
  });
  if (groups.size > shown.length) lines.push(`- and ${groups.size - shown.length} more kinds`);
  return (
    `PRODUCT LIST SUMMARY, from the business's own list (${products.length} products):\n${lines.join('\n')}\n` +
    'They asked what is available: give a short, tidy summary of this (the kinds, a few examples with prices; up to 8 short lines is fine), then ask which one they want.'
  );
}

// The product part of the prompt for this one message.
export function catalogContext(products, { message, history = [], photos = false }) {
  if (!products.length) return '';
  // Asking what there is, with no particular product named.
  if (asksForCatalog(message) && !searchProducts(products, [{ text: message }]).length) return catalogOverview(products);
  const earlier = history
    .slice(-4)
    .reverse()
    .map((m, i) => ({ text: m.body, weight: 0.4 / (i + 1) }));
  const matches = searchProducts(products, [{ text: message, weight: 1 }, ...earlier]);
  if (matches.length) {
    return `PRODUCTS matching this chat (from the business's own list; ${products.length} products in total):\n${matches.map((m) => productLine(m.product, { photos })).join('\n')}`;
  }
  return 'PRODUCTS: nothing in the business\'s list matches this message. If they asked about a product, its price or stock, say you will check and the team will confirm. Delivery, payment and other shop questions are answered from the business information above.';
}
