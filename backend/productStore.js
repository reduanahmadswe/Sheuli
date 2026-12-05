// Saving products added by hand, and their photos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from './config.js';
import { getDb } from './db.js';
import { cleanProduct, imagesOf, IMAGE_NAME_RE } from './productForm.js';
import { imageType, CatalogError, MAX_IMAGE_BYTES } from './sheetParse.js';

const MAX_PRODUCTS = 2000;
const MAX_PHOTOS = 1000;
const imageDir = () => path.join(config.dataDir, 'product-images');

function extraOf(id) {
  const row = getDb().prepare('SELECT extra FROM products WHERE id = ? AND manual = 1').get(id);
  if (!row) throw new CatalogError('Product not found.', 404);
  return JSON.parse(row.extra);
}

export function removeImages(names) {
  for (const name of names) if (IMAGE_NAME_RE.test(name)) fs.rmSync(path.join(imageDir(), name), { force: true });
}

export function saveProduct(input, id = null) {
  const { row, extra } = cleanProduct(input);
  const values = { ...row, extra: JSON.stringify(extra) };
  const db = getDb();
  if (id === null) {
    if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n >= MAX_PRODUCTS) throw new CatalogError('The product list is full.');
    return db
      .prepare(
        `INSERT INTO products (name, price, quantity, in_stock, description, sku, category, manual, extra)
         VALUES (@name, @price, @quantity, @inStock, @description, @sku, @category, 1, @extra)`
      )
      .run(values).lastInsertRowid;
  }
  const before = imagesOf(extraOf(id));
  db.prepare(
    `UPDATE products SET name = @name, price = @price, quantity = @quantity, in_stock = @inStock,
     description = @description, sku = @sku, category = @category, extra = @extra WHERE id = @id`
  ).run({ ...values, id });
  const kept = new Set(imagesOf(extra));
  removeImages(before.filter((n) => !kept.has(n)));
  return id;
}

export function deleteProduct(id) {
  const extra = extraOf(id);
  getDb().prepare('DELETE FROM products WHERE id = ?').run(id);
  removeImages(imagesOf(extra));
}

export function saveImage(buffer) {
  const mimetype = Buffer.isBuffer(buffer) && imageType(buffer);
  if (!mimetype) throw new CatalogError('Upload a JPG, PNG or WebP photo.');
  if (buffer.length > MAX_IMAGE_BYTES) throw new CatalogError('The photo must be 4 MB or smaller.', 413);
  fs.mkdirSync(imageDir(), { recursive: true });
  if (fs.readdirSync(imageDir()).length >= MAX_PHOTOS) throw new CatalogError('Too many product photos.');
  const ext = mimetype === 'image/png' ? 'png' : mimetype === 'image/webp' ? 'webp' : 'jpg';
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(imageDir(), name), buffer);
  return name;
}

export function imagePath(name) {
  if (!IMAGE_NAME_RE.test(name)) throw new CatalogError('Photo not found.', 404);
  const file = path.join(imageDir(), name);
  if (!fs.existsSync(file)) throw new CatalogError('Photo not found.', 404);
  return file;
}
