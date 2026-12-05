// An invoice as a PDF file, drawn by the same Chromium that WhatsApp uses.
// Costs no AI points. Any problem simply means the text invoice is sent.
import { accountProfile } from './account.js';
import { money } from './productSearch.js';
import { getWhatsAppBrowser, getBrowserExecutablePath } from './whatsapp.js';
import logger from './logger.js';

const TIMEOUT_MS = 30_000;

const WORDS = {
  english: { invoice: 'Invoice', billTo: 'Bill to', item: 'Description', qty: 'Qty', rate: 'Rate', amount: 'Amount', subtotal: 'Subtotal', discount: 'Discount', delivery: 'Delivery', total: 'Total' },
  bangla: { invoice: 'ইনভয়েস', billTo: 'ক্রেতা', item: 'বিবরণ', qty: 'পরিমাণ', rate: 'দর', amount: 'টাকা', subtotal: 'সাবটোটাল', discount: 'ছাড়', delivery: 'ডেলিভারি চার্জ', total: 'সর্বমোট' }
};

const escape = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function invoiceHtml(invoice, settings, business, language = 'english') {
  const w = WORDS[language] || WORDS.english;
  const c = invoice.customer;
  const sum = (label, value, strong = false) => `<div class="sum${strong ? ' total' : ''}"><span>${escape(label)}</span><span>${escape(value)}</span></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font:13px/1.5 "Noto Sans","Noto Sans Bengali",system-ui,sans-serif;color:#0f172a;margin:0}
header{display:flex;justify-content:space-between;gap:16px;border-bottom:4px solid #1d4ed8;padding-bottom:12px}
h1{margin:0;font-size:22px;color:#1d4ed8}small{color:#475569;display:block}.right{text-align:right}
table{width:100%;border-collapse:collapse;margin-top:12px}th{background:#1d4ed8;color:#fff;font-size:12px}
th,td{padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}td{border-bottom:1px solid #e2e8f0}.n{text-align:right;white-space:nowrap}
.sums{margin:12px 0 0 auto;width:260px}.sum{display:flex;justify-content:space-between;gap:12px;padding:2px 0}
.total{border-top:2px solid #1d4ed8;color:#1d4ed8;font-weight:700;font-size:15px}p{white-space:pre-line}.foot{color:#475569;font-size:11px}
</style></head><body>
<header><div><h1>${escape(business?.name || w.invoice)}</h1><small>${escape([business?.phone, business?.email, business?.address].filter(Boolean).join(' · '))}</small></div>
<div class="right"><b>${escape(w.invoice)}</b><br>${escape(invoice.number)}<small>${escape(String(invoice.createdAt || '').slice(0, 10))}</small></div></header>
<p><small>${escape(w.billTo)}</small><b>${escape(c.name)}</b><br>${escape([c.phone, c.address].filter(Boolean).join('\n'))}</p>
<table><thead><tr><th>${escape(w.item)}</th><th class="n">${escape(w.qty)}</th><th class="n">${escape(w.rate)}</th><th class="n">${escape(w.amount)}</th></tr></thead><tbody>
${invoice.items.map((i) => `<tr><td>${escape(i.name)}</td><td class="n">${escape(i.quantity)}</td><td class="n">${escape(money(i.rate))}</td><td class="n">${escape(money(i.rate * i.quantity))}</td></tr>`).join('')}
</tbody></table>
<div class="sums">${sum(w.subtotal, money(invoice.subtotal))}${invoice.discount ? sum(w.discount, `-${money(invoice.discount)}`) : ''}${invoice.delivery ? sum(w.delivery, money(invoice.delivery)) : ''}${sum(w.total, money(invoice.total), true)}</div>
${[invoice.note, settings.footer, settings.terms].filter(Boolean).map((t) => `<p class="foot">${escape(t)}</p>`).join('')}
</body></html>`;
}

// WhatsApp's browser when it is running (no extra memory), otherwise one that
// is closed again straight away.
async function draw(html) {
  const shared = getWhatsAppBrowser();
  let own = null;
  let page = null;
  try {
    if (!shared) {
      const loaded = await import('puppeteer');
      const executablePath = await getBrowserExecutablePath();
      own = await (loaded.default || loaded).launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'], ...(executablePath ? { executablePath } : {}) });
    }
    page = await (shared || own).newPage();
    await page.setJavaScriptEnabled(false);
    await page.setContent(html, { waitUntil: 'load', timeout: TIMEOUT_MS });
    return Buffer.from(await page.pdf({ format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' }, timeout: TIMEOUT_MS }));
  } finally {
    await page?.close().catch(() => {});
    await own?.close().catch(() => {});
  }
}

let render = draw;
// Tests do not start a browser.
export function setPdfRenderer(fn) {
  render = fn || draw;
}

// Ready for a channel's sendMedia, or null when no PDF could be made.
export async function invoiceAttachment(invoice, settings, { language = 'english', caption = '' } = {}) {
  if (settings.pdf === false) return null;
  try {
    const file = await render(invoiceHtml(invoice, settings, accountProfile().business, language));
    const filename = `${String(invoice.number).replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf`;
    return { file: '', kind: 'document', mimetype: 'application/pdf', base64: file.toString('base64'), filename, caption };
  } catch (err) {
    logger.warn({ err: err?.message || err }, 'Could not draw the invoice PDF');
    return null;
  }
}
