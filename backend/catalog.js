// A business account's product list: stored in this bot's own database, filled
// from an uploaded file or from one Google Sheet that is re-read on a timer.
import config from './config.js';
import logger from './logger.js';
import { getDb, getSetting, setSetting } from './db.js';
import { rowsToProducts, parseProductFile, CatalogError, imageType, MAX_IMAGE_BYTES } from './sheetParse.js';
import { createSheetsService, parseSpreadsheetId, ORDERS_TAB } from './services/googleSheets.js';
import { openMasterDb } from './master.js';
import { sellable, imagesOf } from './productForm.js';
import { removeImages } from './productStore.js';
import { accountProfile } from './account.js';

export const SYNC_EVERY_MS = 30 * 60 * 1000;

let sheets = null;
export function sheetsService() {
  if (!sheets) {
    const enabled = Boolean(config.tenantMode && config.tenantId && config.masterDbPath);
    if (enabled) openMasterDb(config.masterDbPath);
    sheets = createSheetsService({ userId: enabled ? config.tenantId : null });
  }
  return sheets;
}
export function setSheetsService(service) {
  sheets = service;
}

export const getSource = () => getSetting('catalogSource', null);
const setSource = (source) => setSetting('catalogSource', source || 'null');

const toProduct = (r) => ({
  ...JSON.parse(r.extra || '{}'),
  id: r.id,
  manual: Boolean(r.manual),
  name: r.name,
  price: r.price,
  priceText: r.price_text,
  stockText: r.stock_text,
  inStock: r.in_stock === null ? null : Boolean(r.in_stock),
  quantity: r.quantity,
  description: r.description,
  sku: r.sku,
  category: r.category
});

// The list as the owner manages it, and as it is sold (variations apart).
export const listCatalog = () => getDb().prepare('SELECT * FROM products ORDER BY id').all().map(toProduct);
export const listProducts = () => listCatalog().flatMap(sellable);
export const countProducts = () => getDb().prepare('SELECT COUNT(*) AS n FROM products').get().n;

export function replaceProducts(products) {
  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO products (name, price, price_text, stock_text, in_stock, quantity, description, sku, category)
     VALUES (@name, @price, @priceText, @stockText, @inStock, @quantity, @description, @sku, @category)`
  );
  db.transaction(() => {
    // Products added by hand are not part of a file or sheet, so they stay.
    db.prepare('DELETE FROM products WHERE manual = 0').run();
    for (const p of products) insert.run({ ...p, inStock: p.inStock === null ? null : p.inStock ? 1 : 0 });
  })();
}

export function clearCatalog() {
  removeImages(listCatalog().flatMap(imagesOf));
  getDb().prepare('DELETE FROM products').run();
  setSource(null);
}

// A file replaces whatever was there, and stops any sheet sync.
export function importFile(buffer, filename, now = new Date()) {
  const { products, skipped } = parseProductFile(buffer, filename);
  replaceProducts(products);
  setSource({ type: 'file', fileName: String(filename || 'products').slice(0, 120), lastSyncAt: now.toISOString(), skipped, error: null });
  return { count: products.length, skipped };
}

// A photo or screenshot of a price list: AI reads it into rows, then the same
// column matching as a file. `read` is swappable for tests.
let tableReader = async (media) => (await import('./ai.js')).readProductTable(media);
export const setTableReader = (fn) => {
  tableReader = fn;
};

export async function importImage(buffer, filename, now = new Date()) {
  const mimetype = imageType(buffer);
  if (!mimetype) throw new CatalogError('Upload a JPG, PNG or WebP photo of your price list.');
  if (buffer.length > MAX_IMAGE_BYTES) throw new CatalogError('The photo must be 4 MB or smaller.', 413);
  const { hasCredit } = await import('./credits.js');
  if (!hasCredit()) throw new CatalogError('Reading a photo needs points. Add points, or upload an Excel or CSV file.', 402);
  const read = await tableReader({ mimetype, data: buffer.toString('base64') });
  if (read?.model) {
    const { recordApiCost } = await import('./costGuard.js');
    recordApiCost(read.model, read.promptTokens, read.completionTokens, 'image', read.cachedTokens).catch(() => {});
  }
  if (!read?.rows?.length || read.rows.length < 2) throw new CatalogError('No product list could be read from this photo. Use a clear, straight photo or a screenshot.');
  const { products, skipped } = rowsToProducts(read.rows);
  replaceProducts(products);
  setSource({ type: 'file', fileName: String(filename || 'photo').slice(0, 120), fromImage: true, lastSyncAt: now.toISOString(), skipped, error: null });
  return { count: products.length, skipped };
}

// Reads one tab; the product list is only replaced if that worked.
async function readSheet(spreadsheetId, tab) {
  const { products, skipped } = rowsToProducts(await sheetsService().rows(spreadsheetId, tab));
  return { products, skipped };
}

export async function chooseSheet({ link, tab = '' }, now = new Date()) {
  const spreadsheetId = parseSpreadsheetId(link);
  if (!spreadsheetId) throw new CatalogError('Paste the link of a Google Sheet.');
  const { title, tabs } = await sheetsService().info(spreadsheetId);
  const chosen = tab || tabs.find((t) => t !== ORDERS_TAB);
  if (!chosen || !tabs.includes(chosen) || chosen === ORDERS_TAB) throw new CatalogError('Choose the tab that holds your products.');
  const { products, skipped } = await readSheet(spreadsheetId, chosen);
  replaceProducts(products);
  setSource({ type: 'sheet', spreadsheetId, title, tabs, tab: chosen, lastSyncAt: now.toISOString(), lastTryAt: now.toISOString(), skipped, error: null });
  return { count: products.length, skipped };
}

let syncing = null;

export function syncSheet(now = new Date()) {
  syncing ||= (async () => {
    const source = getSource();
    if (source?.type !== 'sheet') throw new CatalogError('No Google Sheet is selected.', 409);
    try {
      const { tabs, title } = await sheetsService().info(source.spreadsheetId);
      const { products, skipped } = await readSheet(source.spreadsheetId, source.tab);
      // The owner may have picked another source while this was reading.
      if (getSource()?.spreadsheetId !== source.spreadsheetId || getSource()?.tab !== source.tab) return { count: countProducts(), skipped: 0 };
      replaceProducts(products);
      setSource({ ...source, tabs, title, skipped, lastSyncAt: now.toISOString(), lastTryAt: now.toISOString(), error: null });
      return { count: products.length, skipped };
    } catch (err) {
      const current = getSource();
      if (current?.spreadsheetId === source.spreadsheetId) setSource({ ...current, lastTryAt: now.toISOString(), error: err.message });
      throw err;
    }
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

export async function syncSheetIfDue(now = new Date()) {
  const source = getSource();
  if (source?.type !== 'sheet' || now - Date.parse(source.lastTryAt || 0) < SYNC_EVERY_MS) return false;
  if (accountProfile().accountType !== 'business' || !sheetsService().connected()) return false;
  try {
    await syncSheet(now);
  } catch (err) {
    logger.warn({ err: err.message }, 'Product sheet sync failed; keeping the last list');
  }
  return true;
}
