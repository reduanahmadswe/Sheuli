// Reading product lists (CSV, Excel, Google Sheets rows) and finding the
// products a customer means. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { runCases } from './helpers/run.mjs';
import { makeXlsx } from './helpers/makeXlsx.mjs';
import { parseCsv, parseProductFile, parsePrice, parseStock, rowsToProducts } from '../sheetParse.js';
import { searchProducts, resolveProduct, catalogContext } from '../productSearch.js';

const SHOP = rowsToProducts([
  ['Name', 'Price', 'Stock', 'Description', 'SKU', 'Category'],
  ['জামদানি শাড়ি', '2500', '5', 'হাতে বোনা', 'SR-01', 'শাড়ি'],
  ['Cotton Panjabi Blue', '1200', 'in stock', '', 'PJ-01', 'Panjabi'],
  ['Cotton Panjabi White', '1300', 'out of stock', '', 'PJ-02', 'Panjabi'],
  ['Leather Wallet', 'call', '', 'genuine leather', 'WL-9', 'Accessories'],
  ...Array.from({ length: 30 }, (_, i) => [`Filler item ${i}`, '10', '1', '', `F-${i}`, 'Misc'])
]).products;

const names = (matches) => matches.map((m) => m.product.name);

await runCases('catalog', {
  'CSV with quotes, commas, line breaks and a BOM': () => {
    const rows = parseCsv(Buffer.from('﻿name,price,description\r\n"Bag, large",500,"says ""hi""\nsecond line"\r\n'));
    assert.deepEqual(rows[1], ['Bag, large', '500', 'says "hi"\nsecond line']);
    assert.equal(parseCsv('a;b\n1;2')[1][1], '2');
  },
  'Bangla headers and Bangla digits are understood': () => {
    const csv = 'পণ্যের নাম,দাম (টাকা),স্টক,বিবরণ,কোড\nশাড়ি,"৳ ১,২৫০",১২ টি,নরম,ক-১\nপাঞ্জাবি,৯০০,নেই,,\n';
    const { products } = parseProductFile(Buffer.from(csv), 'list.csv');
    assert.deepEqual([products[0].price, products[0].quantity, products[0].inStock, products[0].sku], [1250, 12, true, 'ক-১']);
    assert.deepEqual([products[1].price, products[1].inStock], [900, false]);
  },
  'an unclear price or stock is kept as text, never guessed': () => {
    assert.equal(parsePrice('500-700'), null);
    assert.equal(parsePrice('Tk. 1,200/-'), 1200);
    assert.deepEqual(parseStock('soon'), { stockText: 'soon', inStock: null, quantity: null });
  },
  'an .xlsx file is read, with a title above the header': () => {
    const file = makeXlsx([['My <shop> & co'], ['Product Name', 'Unit Price', 'Qty'], ['Tea & Coffee', 120.5, 0], ['Mug', 0.1 + 0.2, 3], ['', 5, 1]]);
    const { products, skipped } = parseProductFile(file, 'p.xlsx');
    assert.deepEqual(products.map((p) => [p.name, p.price, p.inStock]), [['Tea & Coffee', 120.5, false], ['Mug', 0.3, true]]);
    assert.equal(skipped, 1);
  },
  'bad files are refused with a reason': () => {
    assert.throws(() => parseProductFile(Buffer.from('just,some\n1,2'), 'x.csv'), /No product name column/);
    assert.throws(() => parseProductFile(Buffer.from('PK\x03\x04broken'), 'x.xlsx'), /not a valid/);
    assert.throws(() => parseProductFile(Buffer.from([0xd0, 0xcf, 0, 0]), 'old.xls'), /Save the file as/);
    assert.throws(() => parseProductFile(Buffer.alloc(1_000_001, 97), 'big.csv'), /1 MB/);
  },
  'a zip that unpacks into too much is refused': () => {
    const bomb = makeXlsx([['name'], ['x']], { padding: ' '.repeat(25_000_000) });
    assert.throws(() => parseProductFile(bomb, 'bomb.xlsx'), /damaged or too large/);
  },
  'search finds Bangla, English, endings and the other script': () => {
    assert.equal(names(searchProducts(SHOP, [{ text: 'জামদানি শাড়িটার দাম কত?' }]))[0], 'জামদানি শাড়ি');
    assert.equal(names(searchProducts(SHOP, [{ text: 'jamdani saree ache?' }]))[0], 'জামদানি শাড়ি');
    assert.equal(names(searchProducts(SHOP, [{ text: 'wallets price' }]))[0], 'Leather Wallet');
    assert.equal(names(searchProducts(SHOP, [{ text: 'PJ-02 koto' }]))[0], 'Cotton Panjabi White');
    assert.deepEqual(searchProducts(SHOP, [{ text: 'apnar dam koto?' }]), []);
  },
  'only the relevant products go to the model': () => {
    const context = catalogContext(SHOP, { message: 'panjabi koto?' });
    assert.match(context, /Cotton Panjabi Blue \| ৳1,200 \| in stock/);
    assert.match(context, /OUT OF STOCK/);
    assert.doesNotMatch(context, /Filler|Wallet/);
  },
  'earlier messages help "eta koto?"': () => {
    assert.match(catalogContext(SHOP, { message: 'eta koto?', history: [{ body: 'leather wallet dekhan' }] }), /Leather Wallet \| call/);
  },
  'nothing found means "I will check", a list question gets an overview': () => {
    assert.match(catalogContext(SHOP, { message: 'refrigerator ache?' }), /you will check/);
    const overview = catalogContext(SHOP, { message: 'ki ki ache?' });
    assert.match(overview, /PRODUCT LIST SUMMARY, from the business's own list \(34 products\)/);
    assert.ok(overview.split('\n').length < 14);
  },
  'a product name resolves only when it is clear': () => {
    assert.equal(resolveProduct(SHOP, 'SR-01').product.name, 'জামদানি শাড়ি');
    assert.equal(resolveProduct(SHOP, 'blue panjabi').product.name, 'Cotton Panjabi Blue');
    assert.equal(resolveProduct(SHOP, 'panjabi').options.length, 2);
    assert.deepEqual(resolveProduct(SHOP, 'television'), {});
  }
});
