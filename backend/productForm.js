// A product added by hand: checking the form, turning variations into things
// that can be sold, and bulk prices. Pure (tests/shopExtras.test.mjs).
import { latinDigits, CatalogError } from './sheetParse.js';

export const MAX_VARIATIONS = 30;
export const MAX_IMAGES = 8;
export const IMAGE_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const blank = (v) => v === undefined || v === null || String(v).trim() === '';

function amount(v, label, { required = false } = {}) {
  if (blank(v)) {
    if (required) throw new CatalogError(`${label} is required.`);
    return null;
  }
  const n = Number(latinDigits(v));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) throw new CatalogError(`${label} must be a number.`);
  return Math.round(n * 100) / 100;
}

function count(v, label) {
  const n = amount(v, label, { required: true });
  if (!Number.isInteger(n)) throw new CatalogError(`${label} must be a whole number.`);
  return n;
}

const images = (list, max) => (Array.isArray(list) ? list.filter((f) => IMAGE_NAME_RE.test(f)).slice(0, max) : []);

export function cleanProduct(input = {}) {
  const name = line(input.name, 150);
  if (!name) throw new CatalogError('Product name is required.');
  const description = String(input.description ?? '').trim().slice(0, 2000);
  if (!description) throw new CatalogError('Description is required.');

  const list = Array.isArray(input.variations) ? input.variations : [];
  if (list.length > MAX_VARIATIONS) throw new CatalogError('Too many variations.');
  const variations = list.map((v) => {
    const out = {
      color: line(v?.color, 40),
      size: line(v?.size, 40),
      sku: line(v?.sku, 40),
      price: amount(v?.price, 'Variation price'),
      stock: count(v?.stock, 'Variation stock'),
      images: images(v?.images, 4)
    };
    if (!out.color && !out.size && !out.sku) throw new CatalogError('Give each variation a color, size or SKU.');
    return out;
  });
  if (new Set(variations.map(variationLabel)).size !== variations.length) throw new CatalogError('Two variations are the same.');

  const discounts = (Array.isArray(input.discounts) ? input.discounts : [])
    .slice(0, 5)
    .map((d) => ({ minQty: count(d?.minQty, 'Minimum quantity'), price: amount(d?.price, 'Bulk price', { required: true }) }))
    .sort((a, b) => a.minQty - b.minQty);
  if (discounts.some((d) => d.minQty < 2)) throw new CatalogError('A bulk price starts from 2 pieces.');

  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : String(input.tags ?? '').split(',')).map((t) => line(t, 30)).filter(Boolean))].slice(0, 15);
  const basePrice = amount(input.price, 'Price', { required: true });
  const flashPrice = amount(input.flashPrice, 'Flash price');
  const quantity = variations.length ? variations.reduce((t, v) => t + v.stock, 0) : count(input.stock, 'Total stock');

  return {
    row: {
      name,
      description,
      price: flashPrice ?? basePrice,
      quantity,
      inStock: quantity > 0 ? 1 : 0,
      sku: line(input.sku, 40),
      category: line(input.category, 60)
    },
    extra: {
      basePrice,
      flashPrice,
      regularPrice: amount(input.regularPrice, 'Regular price'),
      brand: line(input.brand, 60),
      freeDelivery: input.freeDelivery === true,
      tags,
      images: images(input.images, MAX_IMAGES),
      variations,
      discounts
    }
  };
}

export const variationLabel = (v) => [v.color, v.size].filter(Boolean).join(' / ') || v.sku;

// Each variation is sold as its own item, so search, prices and orders need
// nothing special.
export function sellable(product) {
  if (!product.variations?.length) return [product];
  return product.variations.map((v) => ({
    ...product,
    name: `${product.name} (${variationLabel(v)})`,
    sku: v.sku,
    price: v.price ?? product.price,
    quantity: v.stock,
    inStock: v.stock > 0,
    images: v.images?.length ? v.images : product.images,
    variations: []
  }));
}

export function unitPriceFor(product, quantity) {
  if (product.price === null) return null;
  const prices = (product.discounts || []).filter((d) => quantity >= d.minQty).map((d) => d.price);
  return Math.min(product.price, ...prices);
}

export const imagesOf = (extra) => [...(extra.images || []), ...(extra.variations || []).flatMap((v) => v.images || [])];
