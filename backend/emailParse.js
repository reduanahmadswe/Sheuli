// Reading Gmail messages, deciding which ones may be answered, matching the
// owner's sender rules and writing a reply as MIME. Pure (tests/email.test.mjs).
import crypto from 'node:crypto';

export const RULE_ACTIONS = ['auto', 'draft', 'ignore', 'block'];
export const MAX_BODY_CHARS = 4000;

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export const header = (message, name) =>
  message?.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

// RFC 2047 words ("=?utf-8?B?...?=") in names and subjects.
export function decodeWords(value) {
  return String(value || '')
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (all, charset, encoding, data) => {
      try {
        const bytes =
          encoding.toLowerCase() === 'b'
            ? Buffer.from(data, 'base64')
            : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
        return new TextDecoder(charset).decode(bytes);
      } catch {
        return all;
      }
    });
}

export function parseAddress(value) {
  const text = String(value || '').trim();
  const angled = /^(.*)<([^<>]*)>\s*$/.exec(text);
  const email = (angled ? angled[2] : text).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return null;
  const name = angled ? decodeWords(angled[1].trim().replace(/^"|"$/g, '')).trim() : '';
  return { email, name: name.slice(0, 100) };
}

const decodeData = (data) => Buffer.from(String(data || ''), 'base64url').toString('utf8');

function findPart(part, type) {
  if (!part) return '';
  if (part.mimeType === type && part.body?.data && !part.filename) return decodeData(part.body.data);
  for (const child of part.parts || []) {
    const found = findPart(child, type);
    if (found) return found;
  }
  return '';
}

export function htmlToText(html) {
  return String(html || '')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<blockquote[\s\S]*<\/blockquote>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ');
}

// What the sender wrote this time: the quoted earlier mail is cut off.
export function stripQuoted(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^\s*(>|On .{5,200} wrote:\s*$|-{2,}\s*(Original|Forwarded) message|_{10,}|From:\s.+@)/i.test(l));
  return (cut > 0 ? lines.slice(0, cut) : lines).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function messageText(message) {
  const plain = findPart(message?.payload, 'text/plain');
  const text = plain || htmlToText(findPart(message?.payload, 'text/html'));
  return (stripQuoted(text) || String(message?.snippet || '')).slice(0, MAX_BODY_CHARS);
}

const ROBOT_LOCAL = /^(no[._-]?reply|do[._-]?not[._-]?reply|mailer-daemon|postmaster|bounces?|notifications?|newsletter|auto[._-]?reply)([._+-].*)?$/i;
const BULK_LABELS = ['SPAM', 'TRASH', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS', 'DRAFT', 'SENT'];

// Why a message must never be answered, or null. Answering machines and lists
// is how mail loops start.
export function automatedReason(message, from) {
  if (!from) return 'no_sender';
  if (ROBOT_LOCAL.test(from.email.split('@')[0])) return 'no_reply';
  const auto = header(message, 'Auto-Submitted').trim().toLowerCase();
  if (auto && auto !== 'no') return 'automatic';
  if (header(message, 'X-Autoreply') || header(message, 'X-Autorespond')) return 'automatic';
  if (header(message, 'List-Id') || header(message, 'List-Unsubscribe')) return 'mailing_list';
  if (/^(bulk|list|junk|auto_reply)$/i.test(header(message, 'Precedence').trim())) return 'bulk';
  if ((message?.labelIds || []).some((l) => BULK_LABELS.includes(l))) return 'bulk';
  if (/^<>$/.test(header(message, 'Return-Path').trim())) return 'automatic';
  return null;
}

// "name@shop.com" or "@shop.com" (the whole domain and its subdomains).
export function normalizePattern(value) {
  const text = String(value || '').trim().toLowerCase();
  if (EMAIL_RE.test(text)) return text;
  return /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text) ? text : null;
}

// An exact address beats its domain, a longer domain beats a shorter one.
export function ruleFor(email, rules) {
  const address = String(email || '').toLowerCase();
  const exact = rules.find((r) => r.pattern === address);
  if (exact) return exact.action;
  const domain = address.split('@')[1] || '';
  const match = rules
    .filter((r) => r.pattern.startsWith('@') && (domain === r.pattern.slice(1) || domain.endsWith(`.${r.pattern.slice(1)}`)))
    .sort((a, b) => b.pattern.length - a.pattern.length)[0];
  return match?.action || null;
}

// Header values come from strangers: a line break would start a new header.
const oneLine = (value) => String(value || '').replace(/[\r\n\0]+/g, ' ').trim();
const encodeWord = (value) => {
  const text = oneLine(value);
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const chunks = [];
  let chunk = '';
  for (const char of text) {
    if (Buffer.byteLength(chunk + char) > 42) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  chunks.push(chunk);
  return chunks.map((c) => `=?UTF-8?B?${Buffer.from(c).toString('base64')}?=`).join('\r\n ');
};
const address = (email, name) => {
  const mail = oneLine(email).replace(/[<>,\s]/g, '');
  const label = oneLine(name).replace(/["\\<>]/g, '');
  if (!label) return mail;
  return /^[\x20-\x7e]*$/.test(label) ? `"${label}" <${mail}>` : `${encodeWord(label)} <${mail}>`;
};
const base64Lines = (text) => Buffer.from(text, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');

export const replySubject = (subject) => (/^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim() || '(no subject)'}`);

export function buildMime({ from, fromName, to, toName, subject, text, html, inReplyTo = '', references = '', automatic = false }) {
  const boundary = `sheuli-${crypto.randomBytes(12).toString('hex')}`;
  const parent = oneLine(inReplyTo);
  const headers = [
    `From: ${address(from, fromName)}`,
    `To: ${address(to, toName)}`,
    `Subject: ${encodeWord(subject)}`,
    parent && `In-Reply-To: ${parent}`,
    parent && `References: ${`${oneLine(references)} ${parent}`.trim().split(/\s+/).slice(-10).join('\r\n ')}`,
    automatic && 'Auto-Submitted: auto-replied',
    automatic && 'X-Auto-Response-Suppress: All',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ].filter(Boolean);
  const part = (type, body) => `--${boundary}\r\nContent-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(body)}\r\n`;
  return `${headers.join('\r\n')}\r\n\r\n${part('text/plain', text)}${part('text/html', html)}--${boundary}--\r\n`;
}
