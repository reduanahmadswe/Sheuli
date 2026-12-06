// The Knowledge Base: how the persona and the information sections go into the
// prompt. Small knowledge is sent whole and in a fixed order (so OpenAI can
// cache it); large knowledge is cut to the parts this message is about.
// Pure (tests/knowledge.test.mjs).
import { tokenize } from './productSearch.js';

export const KB_SECTIONS = ['persona', 'faq', 'delivery', 'return_refund', 'about', 'contact'];
// A personal account only has the persona box; the shop sections belong to a
// business (anything already stored for them is kept, just never used).
export const PERSONAL_SECTIONS = ['persona'];
export const sectionsFor = (business) => (business ? KB_SECTIONS : PERSONAL_SECTIONS);
export const MAX_SECTION = 5000;
export const MAX_PERSONA = 3000;
export const KNOWLEDGE_BUDGET = 3000;

const LABELS = { faq: 'FAQ', delivery: 'Delivery', return_refund: 'Return & Refund', about: 'About', contact: 'Contact' };

// Words that point at a section even when its text does not repeat them.
const HINTS = {
  delivery: 'delivery deliver shipping courier charge koto din ডেলিভারি কুরিয়ার চার্জ',
  return_refund: 'return refund exchange change ferot bodol রিটার্ন রিফান্ড ফেরত বদল',
  contact: 'contact phone number address location email thikana kothay নম্বর ঠিকানা কোথায় ফোন',
  about: 'about who company shop ke apnara আপনারা কোম্পানি'
};

export const personaContext = (kb = {}) => {
  const text = String(kb.persona || '').trim().slice(0, MAX_PERSONA);
  return text ? `HOW THE OWNER WANTS YOU TO SPEAK AND BEHAVE (this never allows inventing facts):\n${text}` : '';
};

export function selectKnowledge(kb = {}, message = '', base = '', budget = KNOWLEDGE_BUDGET) {
  const parts = [];
  if (String(base).trim()) parts.push({ key: '', text: String(base).trim() });
  for (const key of Object.keys(LABELS)) {
    const text = String(kb[key] || '').trim();
    if (text) parts.push({ key, text });
  }
  const render = (list) => list.map((p) => (p.key ? `[${LABELS[p.key]}]\n${p.text}` : p.text)).join('\n\n');
  const whole = render(parts);
  if (whole.length <= budget) return whole;

  const asked = new Set(tokenize(message).filter((t) => t.length > 1));
  const blocks = parts.flatMap((p) => {
    const hinted = tokenize(HINTS[p.key] || '').some((t) => asked.has(t));
    return p.text.split(/\n\s*\n/).map((text) => ({
      key: p.key,
      text: text.trim().slice(0, 1200),
      score: tokenize(text).filter((t) => asked.has(t)).length + (hinted ? 3 : 0)
    }));
  });
  let left = budget;
  const kept = new Set();
  for (const block of [...blocks].sort((a, b) => b.score - a.score)) {
    if (block.text.length > left) continue;
    kept.add(block);
    left -= block.text.length;
  }
  return render(blocks.filter((b) => kept.has(b)));
}
