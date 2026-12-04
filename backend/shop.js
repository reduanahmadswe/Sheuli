// What a business account's catalog adds to an AI reply: the matching
// products, the order rules and the order tools.
import { accountProfile } from './account.js';
import { listProducts } from './catalog.js';
import { catalogContext, money } from './productSearch.js';
import { getOrderSettings, orderFields, orderTools, orderRules, draftOrderContext, runOrderTool, latestIncomingId } from './orders.js';

export const CATALOG_RULES =
  'PRODUCT FACTS: quote prices, stock and product details only from the PRODUCTS notes or the information given. ' +
  'Never guess or calculate a price or discount that is not written there. If it is not listed, say you will check and the team will confirm. ' +
  'If a product is out of stock, say so.';

// null for personal accounts and businesses with no products.
export function shopFor({ contactId, contactName = '', message, history = [], allowOrders = true }) {
  if (accountProfile().accountType !== 'business') return null;
  const products = listProducts();
  if (!products.length) return null;
  const ordering = getOrderSettings().enabled;
  const takeOrders = ordering && allowOrders;
  const turn = takeOrders ? latestIncomingId(contactId) : 0;
  const fields = takeOrders ? orderFields() : [];
  return {
    rules: [
      CATALOG_RULES,
      takeOrders ? orderRules(fields) : '',
      ordering && !allowOrders ? 'This is a test chat: no real order can be placed here. Say so if they try to order.' : ''
    ].filter(Boolean).join('\n'),
    context: [catalogContext(products, { message, history }), takeOrders ? draftOrderContext(contactId) : ''].filter(Boolean).join('\n'),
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

