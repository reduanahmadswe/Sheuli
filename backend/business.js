// Business accounts: validating the business profile, telling whether the
// business is open right now, and the short business section of the AI prompt.
// Dependency-free apart from schedule.js so it can be unit tested
// (tests/business.test.mjs). FAQ, products and prices are not stored here:
// they live in the existing "Information to share" (settings.knowledge).
import { WEEKDAYS, getZonedParts, toMinutes } from './schedule.js';
import { CURRENCY_SYMBOLS } from './productSearch.js';

export const BUSINESS_CATEGORIES = [
  'shop', 'restaurant', 'agency', 'freelancer', 'education', 'health', 'beauty',
  'services', 'ecommerce', 'organization', 'clothing', 'electronics', 'grocery', 'pharmacy', 'furniture',
  'travel', 'realestate', 'it', 'automobile', 'manufacturing', 'other'
];

// A public chat page address: /c/<slug>.
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function validTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Returns { value } or { error }. Anything optional may be empty.
export function validateBusiness(input = {}, defaults = {}) {
  const name = text(input.name, 80);
  if (!name) return { error: 'Business name is required.' };

  const category = text(input.category, 40).toLowerCase() || 'other';
  if (!BUSINESS_CATEGORIES.includes(category)) return { error: 'Choose a business category.' };

  let website = text(input.website, 200);
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  if (website) {
    try {
      const url = new URL(website);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad');
    } catch {
      return { error: 'Website must be a valid address.' };
    }
  }

  const email = text(input.email, 120).toLowerCase();
  if (email && !EMAIL_RE.test(email)) return { error: 'Business email is not valid.' };

  const phone = text(input.phone, 30);
  if (phone && !/^[+0-9 ()-]{5,30}$/.test(phone)) return { error: 'Contact number is not valid.' };

  const days = Array.isArray(input.workingDays) ? [...new Set(input.workingDays.map(String))] : null;
  if (!days || days.some((d) => !WEEKDAYS.includes(d))) return { error: 'Working days are not valid.' };

  const openTime = text(input.openTime, 5) || '09:00';
  const closeTime = text(input.closeTime, 5) || '18:00';
  if (!TIME_RE.test(openTime) || !TIME_RE.test(closeTime)) return { error: 'Opening and closing times must be HH:MM.' };
  if (openTime === closeTime) return { error: 'Opening and closing times cannot be the same.' };

  const timezone = text(input.timezone, 60) || defaults.timezone || 'Asia/Dhaka';
  if (!validTimezone(timezone)) return { error: 'Timezone is not valid.' };

  const logoUrl = text(input.logoUrl, 500);
  if (logoUrl && !/^https:\/\//i.test(logoUrl)) return { error: 'Logo must be an https:// image link.' };

  const currency = text(input.currency, 3).toUpperCase() || 'BDT';
  if (!Object.hasOwn(CURRENCY_SYMBOLS, currency)) return { error: 'Choose a currency.' };

  const slug = text(input.slug, 60).toLowerCase();
  if (slug && !SLUG_RE.test(slug)) return { error: 'The page link can use 3 to 40 small letters, numbers and hyphens.' };

  return {
    value: {
      currency,
      slug,
      name,
      category,
      description: String(input.description ?? '').trim().slice(0, 600),
      website,
      email,
      phone,
      address: text(input.address, 200),
      workingDays: WEEKDAYS.filter((d) => days.includes(d)),
      openTime,
      closeTime,
      timezone,
      logoUrl
    }
  };
}

// Open now? Handles hours that pass midnight (e.g. 18:00–02:00), counting the
// after-midnight part as the previous day's opening.
export function isOpenNow(business, now = new Date()) {
  if (!business) return null;
  const days = business.workingDays || [];
  const { weekday, time } = getZonedParts(now, business.timezone || 'Asia/Dhaka');
  const cur = toMinutes(time);
  const open = toMinutes(business.openTime);
  const close = toMinutes(business.closeTime);
  if (open < close) return days.includes(weekday) && cur >= open && cur < close;
  const yesterday = WEEKDAYS[(WEEKDAYS.indexOf(weekday) + 6) % 7];
  return (days.includes(weekday) && cur >= open) || (days.includes(yesterday) && cur < close);
}

function to12h(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

// Kept short: it is sent with every reply.
export function businessContext(business, now = new Date()) {
  if (!business?.name) return '';
  const lines = [`BUSINESS: ${business.name}${business.category && business.category !== 'other' ? ` (${business.category})` : ''}.`];
  if (business.description) lines.push(`About: ${business.description}`);
  const days = business.workingDays?.length ? business.workingDays.join(', ') : 'not set';
  lines.push(`Hours: ${days}, ${to12h(business.openTime)}–${to12h(business.closeTime)} (${business.timezone}).`);
  const open = isOpenNow(business, now);
  lines.push(
    open
      ? 'Right now the business is OPEN.'
      : 'Right now the business is CLOSED: say so politely, take the question, and say the team will reply during opening hours.'
  );
  const contact = [business.phone && `phone ${business.phone}`, business.email && `email ${business.email}`, business.website && `website ${business.website}`, business.address && `address ${business.address}`].filter(Boolean);
  if (contact.length) lines.push(`Contact details you may share: ${contact.join('; ')}.`);
  return lines.join('\n');
}

// System prompt opening for a business account (replaces the personal one).
export function buildBusinessSystemPrompt({ assistant, business, platform = 'WhatsApp' }) {
  const name = business?.name || 'the business';
  return (
    `You are ${assistant}, the customer assistant of ${name}, replying to customers' ${platform} messages. ` +
    'Be warm, polite and professional: simple words, 1–3 short lines, never robotic ("As an AI..."). ' +
    'Answer questions about the business, its products, services, prices and hours ONLY from the information given; ' +
    'if something is not given, say the team will confirm. Never invent prices, stock, discounts or delivery dates, and never make commitments. ' +
    'For orders, bookings or complaints, collect the needed details (name, what they need, a convenient time) and say the team will follow up. ' +
    'Never share private information about the owner or staff. ' +
    `You speak for ${name} as its team ("we"): never call yourself a personal assistant or any person’s assistant, even if earlier messages did. ` +
    `When they only greet you, thank them for contacting ${name} and ask which product or service they need, or whether they want to order.\n` +
    'LANGUAGE: reply in the same language and script as the latest message: Bangla script → Bangla script, English → English, ' +
    'Banglish (Bangla in English letters) → Banglish.'
  );
}
