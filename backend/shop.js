// What a business account's catalog adds to an AI reply: the matching
// products, the order rules and the order tools.
import { accountProfile } from './account.js';
import { listProducts } from './catalog.js';
import { catalogContext, money, normalizeText, priceLabel } from './productSearch.js';
import { getOrderSettings, orderFields, orderTools, orderRules, draftOrderContext, runOrderTool, latestIncomingId } from './orders.js';

export const CATALOG_RULES =
  'PRODUCT FACTS: quote prices, stock and product details only from the PRODUCTS notes or the information given. ' +
  'Never guess or calculate a price or discount that is not written there. If it is not listed, say you will check and the team will confirm. ' +
  'If a product is out of stock, say so.';

export const MAX_PHOTOS_PER_REPLY = 3;
export const PHOTO_RULE =
  'PHOTOS: you can send the picture of a product marked "has photo". When they ask to see it, or when you first suggest it, ' +
  `put [[PHOTO: exact product name]] on its own line at the end (at most ${MAX_PHOTOS_PER_REPLY}). The picture is attached for you: never write a link.`;

// Also the "[Photo: …]" a model may copy from how earlier photos are logged.
const PHOTO_MARK = /\[\[?\s*photo\s*:\s*([^\]]{1,220})\]\]?/gi;

// Takes the marks out of a reply and says which pictures go with it.
export function takePhotos(reply, products = []) {
  const wanted = [];
  const text = String(reply || '')
    .replace(PHOTO_MARK, (_, name) => {
      wanted.push(name.split(' — ')[0]);
      return '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const photos = [];
  for (const name of wanted) {
    const asked = normalizeText(name);
    const product = products.find((p) => p.images?.length && (normalizeText(p.name) === asked || (p.sku && normalizeText(p.sku) === asked)));
    const file = product?.images[0];
    if (file && photos.length < MAX_PHOTOS_PER_REPLY && !photos.some((x) => x.file === file)) {
      photos.push({ file, caption: `${product.name} — ${priceLabel(product)}` });
    }
  }
  return { reply: text, photos };
}

// null for personal accounts and businesses with no products.
export function shopFor({ contactId, contactName = '', message, history = [], allowOrders = true, canPhoto = false }) {
  if (accountProfile().accountType !== 'business') return null;
  const products = listProducts();
  if (!products.length) return null;
  const ordering = getOrderSettings().enabled;
  const takeOrders = ordering && allowOrders;
  const turn = takeOrders ? latestIncomingId(contactId) : 0;
  const fields = takeOrders ? orderFields() : [];
  const photos = canPhoto && products.some((p) => p.images?.length);
  return {
    photosIn: (reply) => takePhotos(reply, photos ? products : []),
    rules: [
      CATALOG_RULES,
      photos ? PHOTO_RULE : '',
      takeOrders ? orderRules(fields) : '',
      ordering && !allowOrders ? 'This is a test chat: no real order can be placed here. Say so if they try to order.' : ''
    ].filter(Boolean).join('\n'),
    context: [catalogContext(products, { message, history, photos }), takeOrders ? draftOrderContext(contactId) : ''].filter(Boolean).join('\n'),
    tools: takeOrders ? orderTools(fields) : null,
    run: (name, args) => runOrderTool(name, args, { contactId, contactName, turn })
  };
}

// What image reading is told about the shop: its product names (up to 80, so
// the prompt stays small), or null for personal accounts and empty shops.
export const IMAGE_PRODUCT_NAMES = 80;
export function imageShopHints() {
  if (accountProfile().accountType !== 'business') return null;
  const products = listProducts();
  if (!products.length) return null;
  return products.slice(0, IMAGE_PRODUCT_NAMES).map((p) => p.name.slice(0, 60));
}

// If the AI fails after an order action, the customer still hears the truth.
export function orderFallback(result, languageHint) {
  if (result?.status === 'placed') {
    const n = result.orderNumber;
    if (languageHint === 'english') return `Your order #${n} has been placed. Total: ${result.total}. Thank you!`;
    if (languageHint === 'banglish') return `Apnar order #${n} newa hoyeche. Total: ${result.total}. Dhonnobad!`;
    return `আপনার অর্ডার #${n} নেওয়া হয়েছে। মোট: ${result.total}। ধন্যবাদ!`;
  }
  if (result?.status === 'ready') {
    const ask = languageHint === 'english' ? 'Shall I confirm this order?' : languageHint === 'banglish' ? 'Order ta confirm korbo?' : 'অর্ডারটা কনফার্ম করব?';
    return `${result.summary}\n${ask}`;
  }
  return null;
}

