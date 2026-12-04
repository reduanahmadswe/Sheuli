// UI guard rails, run with `npm test` (plain Node, no extra packages).
// 1. Every tr('…') string has a Bangla translation, and bn.js has no leftovers.
// 2. No functional text smaller than 11px.
// 3. The theme's text colours stay readable (WCAG AA) in light and dark.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const bn = (await import(path.join(src, 'lib/bn.js'))).default;

const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|css)$/.test(name)) files.push(p);
  }
})(src);
const code = files.filter((f) => !f.endsWith('.css') && !f.endsWith('bn.js'));

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`not ok - ${name}\n  ${err.message.split('\n').join('\n  ')}`);
  }
}

// Turn a JS string literal body into its value (handles \n, \' and \").
const unescape = (s) => s.replace(/\\(n|'|"|\\)/g, (_, c) => (c === 'n' ? '\n' : c));
const used = new Map();
const trCall = /\btr\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
for (const file of code) {
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(trCall)) used.set(unescape(m[2]), path.relative(root, file));
}

check('every tr() string has a Bangla translation', () => {
  const missing = [...used].filter(([key]) => !Object.hasOwn(bn, key));
  assert.equal(missing.length, 0, `Add these to src/lib/bn.js:\n${missing.map(([k, f]) => `${f}: ${JSON.stringify(k)}`).join('\n')}`);
});

check('every Bangla translation keeps the {placeholders} of its English key', () => {
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const broken = Object.entries(bn).filter(([en, bnText]) => vars(en) !== vars(bnText));
  assert.equal(broken.length, 0, broken.map(([k]) => JSON.stringify(k)).join('\n'));
});

check('no text smaller than 11px', () => {
  const tiny = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/text-\[(\d+(?:\.\d+)?)px\]|font-size:\s*(\d+(?:\.\d+)?)px/g)) {
      if (Number(m[1] || m[2]) < 11) tiny.push(`${path.relative(root, file)}: ${m[0]}`);
    }
  }
  assert.equal(tiny.length, 0, tiny.join('\n'));
});

// WCAG relative luminance and contrast ratio.
const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const css = fs.readFileSync(path.join(src, 'index.css'), 'utf8');
function tokens(selector) {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g)].map((m) => [m[1], [+m[2], +m[3], +m[4]]]));
}
const light = tokens(':root');
const dark = { ...light, ...tokens('.dark') };

for (const [themeName, t] of [['light', light], ['dark', dark]]) {
  check(`${themeName} theme: text colours pass WCAG AA`, () => {
    const pairs = [
      ['ink', 'page'], ['ink', 'card'], ['ink', 'soft'],
      ['muted', 'page'], ['muted', 'card'], ['muted', 'soft'],
      ['accent-strong', 'page'], ['accent-strong', 'card']
    ];
    const low = pairs
      .map(([fg, bg]) => [fg, bg, contrast(t[fg], t[bg])])
      .filter(([, , ratio]) => ratio < 4.5)
      .map(([fg, bg, ratio]) => `${fg} on ${bg}: ${ratio.toFixed(2)}:1`);
    assert.equal(low.length, 0, low.join('\n'));
  });
}

check('white button text on the accent passes WCAG AA', () => {
  const ratio = contrast([255, 255, 255], light.accent);
  assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
});

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nall UI checks passed');
