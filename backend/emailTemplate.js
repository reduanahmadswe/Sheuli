// The designed reply: the text inside the business's colour, logo and
// signature. Table layout and inline styles, because that is what mail apps
// understand. Pure (tests/email.test.mjs).
import { CatalogError } from './sheetParse.js';

export const STYLES = ['card', 'simple'];
export const DEFAULT_DESIGN = { style: 'card', color: '#b3431a', logoUrl: '', signature: '', footer: '' };

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const block = (s, max) => String(s ?? '').replace(/\r/g, '').trim().slice(0, max);

export function validateDesign(input = {}, current = DEFAULT_DESIGN) {
  const next = { ...DEFAULT_DESIGN, ...current };
  if (input.style !== undefined) {
    if (!STYLES.includes(input.style)) throw new CatalogError('Choose an email style.');
    next.style = input.style;
  }
  if (input.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new CatalogError('Choose a colour.');
    next.color = input.color.toLowerCase();
  }
  if (input.logoUrl !== undefined) {
    const url = block(input.logoUrl, 500);
    if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) throw new CatalogError('Logo must be an https:// image link.');
    next.logoUrl = url;
  }
  if (input.signature !== undefined) next.signature = block(input.signature, 400);
  if (input.footer !== undefined) next.footer = block(input.footer, 400);
  return next;
}

const paragraphs = (text) =>
  block(text, 8000)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

export function renderEmail({ design = DEFAULT_DESIGN, business = null, body }) {
  const name = business?.name || '';
  const logo = design.logoUrl || business?.logoUrl || '';
  const signature = design.signature || name;
  const contact = [business?.phone, business?.website, business?.address].filter(Boolean).join(' · ');
  const footer = [design.footer, contact].filter(Boolean).join('\n');
  const text = [block(body, 8000), signature && `--\n${signature}`, footer].filter(Boolean).join('\n\n');

  const logoImg = logo ? `<img src="${escape(logo)}" alt="${escape(name)}" height="40" style="display:block;max-height:40px;border:0">` : '';
  const sign = signature ? `<p style="margin:22px 0 0;padding-top:14px;border-top:2px solid ${design.color};font-weight:600">${escape(signature).replace(/\n/g, '<br>')}</p>` : '';
  const foot = footer ? `<p style="margin:0;font-size:12px;line-height:1.5;color:#6b6b76">${escape(footer).replace(/\n/g, '<br>')}</p>` : '';
  const font = "font-family:Arial,'Noto Sans Bengali',sans-serif;font-size:15px;line-height:1.6;color:#1f1c2e";

  if (design.style === 'simple') {
    return { text, html: `<!doctype html><html><body style="margin:0;padding:16px;${font}">${paragraphs(body)}${sign}${logoImg ? `<div style="margin-top:14px">${logoImg}</div>` : ''}${foot ? `<div style="margin-top:14px">${foot}</div>` : ''}</body></html>` };
  }

  const head =
    logoImg || name
      ? `<tr><td style="padding:18px 24px;border-top:6px solid ${design.color};border-bottom:1px solid #eee">${logoImg || `<span style="font-size:19px;font-weight:700;color:${design.color}">${escape(name)}</span>`}</td></tr>`
      : `<tr><td style="height:6px;background:${design.color}"></td></tr>`;
  const html =
    `<!doctype html><html><body style="margin:0;padding:0;background:#f4f2ee">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee;padding:24px 10px"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;${font}">` +
    `${head}<tr><td style="padding:24px">${paragraphs(body)}${sign}</td></tr>` +
    `${foot ? `<tr><td style="padding:14px 24px;background:#faf8f5">${foot}</td></tr>` : ''}` +
    `</table></td></tr></table></body></html>`;
  return { text, html };
}
