// Reading a business's product list: CSV and .xlsx files (and rows from Google
// Sheets) into products. No libraries: an .xlsx is a zip of XML files, and only
// the cell text of one sheet is needed. Pure, so it can be unit tested
// (tests/catalog.test.mjs).
import zlib from 'node:zlib';

export const MAX_PRODUCTS = 2000;
export const MAX_FILE_BYTES = 1_000_000;
export const MAX_IMAGE_BYTES = 4_000_000;

// A photo or screenshot of a price list, by its first bytes: JPEG, PNG or WebP.
export function imageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
const MAX_UNZIPPED_BYTES = 20_000_000;
const MAX_ROWS = MAX_PRODUCTS + 20;
const MAX_COLUMNS = 40;

export class CatalogError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';
export const latinDigits = (value) => String(value ?? '').replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)));

// ── CSV ─────────────────────────────────────────────────────────────────

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  return new TextDecoder('utf-8').decode(buffer).replace(/^﻿/, '');
}

// Excel saves CSV with ; in some regions and "Unicode text" with tabs.
function detectDelimiter(text) {
  const firstLine = text.slice(0, 5000).split('\n')[0].replace(/"[^"]*"/g, '');
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length - 1]);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

export function parseCsv(input) {
  const text = Buffer.isBuffer(input) ? decodeText(input) : String(input).replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if ((cell !== '' || row.length) && rows.length < MAX_ROWS) rows.push([...row, cell]);
  return rows;
}

// ── XLSX ────────────────────────────────────────────────────────────────

// The files inside a zip, found through its central directory.
function zipEntries(buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 65558; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new CatalogError('This is not a valid .xlsx file.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw new CatalogError('This is not a valid .xlsx file.');
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extra = buffer.readUInt16LE(offset + 30);
    const comment = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.set(name, { method, size, local });
    offset += 46 + nameLength + extra + comment;
  }
  return entries;
}

function zipReader(buffer) {
  const entries = zipEntries(buffer);
  let budget = MAX_UNZIPPED_BYTES;
  return {
    names: [...entries.keys()],
    read(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      try {
        const start = entry.local + 30 + buffer.readUInt16LE(entry.local + 26) + buffer.readUInt16LE(entry.local + 28);
        const data = buffer.subarray(start, start + entry.size);
        // The size limit stops a small file that unpacks into gigabytes.
        const out = entry.method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: budget });
        budget -= out.length;
        if (budget <= 0) throw new Error('too large');
        return out.toString('utf8');
      } catch {
        throw new CatalogError('This file is damaged or too large to read.');
      }
    }
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e];
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

// All <t> text inside a string item (rich text has several runs). Phonetic
// guides are not part of the value.
const textRuns = (xml) =>
  [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)]
    .map((m) => unescapeXml(m[1]))
    .join('');

const attr = (attrs, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? '';

function columnIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref)?.[0];
  if (!letters) return -1;
  return [...letters].reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;
}

function firstSheetPath(zip) {
  const workbook = zip.read('xl/workbook.xml') || '';
  const rels = zip.read('xl/_rels/workbook.xml.rels') || '';
  const targets = new Map([...rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  for (const sheet of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    if (/state="(very)?[Hh]idden"/.test(sheet[1])) continue;
    const target = targets.get(attr(sheet[1], 'r:id'));
    if (target) return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
  return zip.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
}

export function parseXlsx(buffer) {
  const zip = zipReader(buffer);
  const sheetPath = firstSheetPath(zip);
  const sheet = sheetPath ? zip.read(sheetPath) : null;
  if (sheet === null) throw new CatalogError('This is not a valid .xlsx file.');
  const shared = [...(zip.read('xl/sharedStrings.xml') || '').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) =>
    textRuns(m[1] || '')
  );

  const rows = [];
  for (const rowMatch of sheet.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    if (rows.length >= MAX_ROWS) break;
    const row = [];
    let next = 0;
    for (const cell of (rowMatch[1] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const at = columnIndex(attr(cell[1], 'r'));
      const column = at >= 0 ? at : next;
      next = column + 1;
      if (column >= MAX_COLUMNS) continue;
      const inner = cell[2] || '';
      const type = attr(cell[1], 't');
      const raw = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1];
      let value = '';
      if (type === 'inlineStr') value = textRuns(inner);
      else if (raw !== undefined) {
        if (type === 's') value = shared[Number(raw)] || '';
        else if (type === 'b') value = raw === '1' ? 'yes' : 'no';
        else if (type === 'e') value = '';
        else if (type === 'str') value = unescapeXml(raw);
        // Excel stores 0.1 + 0.2 style noise; 15 digits hides it.
        else value = Number.isFinite(Number(raw)) ? String(Number(Number(raw).toPrecision(15))) : unescapeXml(raw);
      }
      row[column] = value;
    }
    rows.push(Array.from(row, (v) => v ?? ''));
  }
  return rows;
}

export function parseProductFile(buffer, filename = '') {
  if (!buffer?.length) throw new CatalogError('The file is empty.');
  if (buffer.length > MAX_FILE_BYTES) throw new CatalogError('The file must be 1 MB or smaller.', 413);
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (isZip) return rowsToProducts(parseXlsx(buffer));
  if (/\.xlsx?$/i.test(filename)) throw new CatalogError('Save the file as .xlsx or .csv and upload it again.');
  if (buffer.includes(0) && !(buffer[0] === 0xff && buffer[1] === 0xfe)) throw new CatalogError('Upload an .xlsx or .csv file.');
  return rowsToProducts(parseCsv(buffer));
}

// ── Rows to products ────────────────────────────────────────────────────

// Header names people actually use, in English, Banglish and Bangla.
const HEADERS = {
  name: ['name', 'product', 'product name', 'item', 'item name', 'title', 'naam', 'nam', 'নাম', 'পণ্য', 'পণ্যের নাম', 'প্রোডাক্ট', 'প্রোডাক্টের নাম', 'আইটেম', 'মালের নাম'],
  price: ['price', 'unit price', 'sale price', 'selling price', 'rate', 'amount', 'mrp', 'dam', 'daam', 'দাম', 'মূল্য', 'বিক্রয় মূল্য', 'বিক্রয় মূল্য', 'রেট', 'টাকা'],
  stock: ['stock', 'availability', 'available', 'quantity', 'qty', 'in stock', 'inventory', 'status', 'স্টক', 'মজুদ', 'মজুত', 'পরিমাণ', 'সংখ্যা', 'আছে কিনা', 'অবস্থা'],
  description: ['description', 'details', 'detail', 'about', 'note', 'notes', 'বিবরণ', 'বর্ণনা', 'বিস্তারিত', 'নোট'],
  sku: ['sku', 'code', 'product code', 'item code', 'id', 'product id', 'কোড', 'পণ্য কোড', 'এসকেইউ', 'আইডি'],
  category: ['category', 'type', 'group', 'ক্যাটাগরি', 'ধরন', 'ধরণ', 'শ্রেণি', 'শ্রেণী']
};

// "Price (BDT):" and "price" are the same column.
const headerKey = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[*:।._/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const HEADER_LOOKUP = new Map(Object.entries(HEADERS).flatMap(([field, names]) => names.map((n) => [headerKey(n), field])));

export function mapHeaders(cells) {
  const columns = {};
  cells.forEach((cell, index) => {
    const field = HEADER_LOOKUP.get(headerKey(cell));
    if (field && columns[field] === undefined) columns[field] = index;
  });
  return columns;
}

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// A single clear number, or null for "500-700", "call", etc. Never guessed.
export function parsePrice(value) {
  const text = latinDigits(value)
    .toLowerCase()
    .replace(/৳|bdt|tk\.?|taka|টাকা|\$|usd|€|eur|£|gbp|₹|inr|aed|sar|rm|myr|\/-|\/=|,|\s/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const OUT_WORDS = ['no', 'n', 'false', 'out', 'out of stock', 'stock out', 'stockout', 'sold out', 'unavailable', 'not available', 'nai', 'nei', 'নেই', 'নাই', 'শেষ', 'স্টক আউট', 'স্টক শেষ', 'না'];
const IN_WORDS = ['yes', 'y', 'true', 'in', 'in stock', 'available', 'ache', 'আছে', 'স্টকে আছে', 'হ্যাঁ', 'হ্যা'];

export function parseStock(value) {
  const text = clean(value, 60);
  if (!text) return { stockText: '', inStock: null, quantity: null };
  const lower = text.toLowerCase();
  const number = latinDigits(lower).replace(/,/g, '').replace(/\s*(pcs?|pieces?|টি|টা|পিস)$/u, '');
  if (/^-?\d+(\.\d+)?$/.test(number)) {
    const quantity = Math.max(0, Math.floor(Number(number)));
    return { stockText: text, inStock: quantity > 0, quantity };
  }
  if (OUT_WORDS.includes(lower)) return { stockText: text, inStock: false, quantity: null };
  if (IN_WORDS.includes(lower)) return { stockText: text, inStock: true, quantity: null };
  return { stockText: text, inStock: null, quantity: null };
}

// The header row is the first of the top rows that names a product column, so
// a title above the table does not matter.
export function rowsToProducts(rows) {
  const headerAt = (rows || []).slice(0, 10).findIndex((r) => mapHeaders(r || []).name !== undefined);
  if (headerAt < 0) throw new CatalogError('No product name column found. Add a header row with Name, Price and Stock.');
  const columns = mapHeaders(rows[headerAt]);
  const products = [];
  let skipped = 0;
  for (const row of rows.slice(headerAt + 1)) {
    const cell = (field) => (columns[field] === undefined ? '' : row?.[columns[field]] ?? '');
    const name = clean(cell('name'), 150);
    if (!name) {
      if (row?.some((v) => clean(v, 5))) skipped += 1;
      continue;
    }
    if (products.length >= MAX_PRODUCTS) {
      skipped += 1;
      continue;
    }
    const priceText = clean(cell('price'), 60);
    products.push({
      name,
      price: parsePrice(priceText),
      priceText,
      ...parseStock(cell('stock')),
      description: clean(cell('description'), 500),
      sku: clean(cell('sku'), 60),
      category: clean(cell('category'), 60)
    });
  }
  if (!products.length) throw new CatalogError('No products found under the header row.');
  return { products, skipped, columns: Object.keys(columns) };
}
