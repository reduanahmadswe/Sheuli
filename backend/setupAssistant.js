// Setup Assistant: the owner tells it about themselves in a chat and gets text
// to add to the Knowledge Base. It only ever adds; nothing already saved is
// rewritten or removed, and nothing is saved until the owner presses Add.
import { openai } from './ai.js';
import { getAllSettings, getKnowledgeBase, saveKnowledgeSection } from './db.js';
import { accountProfile } from './account.js';
import { businessContext } from './business.js';
import { KB_SECTIONS, MAX_PERSONA, MAX_SECTION, sectionsFor } from './knowledgeBase.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { cachedTokensOf } from './models.js';
import { CatalogError } from './sheetParse.js';

const MAX_TURNS = 10;
const MAX_TEXT = 1500;
const SHOWN = 700;
const limitOf = (section) => (section === 'persona' ? MAX_PERSONA : MAX_SECTION);

export function readSetupAnswer(raw, sections = KB_SECTIONS) {
  let data;
  try {
    data = JSON.parse(String(raw || '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return { reply: String(raw || '').trim().slice(0, MAX_TEXT), updates: [] };
  }
  const updates = (Array.isArray(data?.updates) ? data.updates : [])
    .map((u) => ({ section: u?.section, add: String(u?.add || '').trim().slice(0, MAX_TEXT) }))
    .filter((u) => sections.includes(u.section) && u.add)
    .slice(0, sections.length);
  return { reply: String(data?.reply || '').trim().slice(0, MAX_TEXT), updates };
}

export async function setupChat(messages) {
  const turns = (Array.isArray(messages) ? messages : [])
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m?.from === 'assistant' ? 'assistant' : 'user', content: String(m?.text || '').trim().slice(0, MAX_TEXT) }))
    .filter((m) => m.content);
  if (turns.at(-1)?.role !== 'user') throw new CatalogError('Write a message first.');
  if (!hasCredit()) throw new CatalogError('You need points to use AI.', 402);
  if (isCostLimitReached()) throw new CatalogError('Today’s AI limit is reached. Try again tomorrow.', 429);

  const settings = getAllSettings();
  const { business } = accountProfile();
  const kb = getKnowledgeBase();
  const sections = sectionsFor(accountProfile().accountType === 'business');
  const saved = sections.map((s) => `[${s}] ${kb[s] ? kb[s].slice(0, SHOWN) : '(empty)'}`).join('\n');
  const who = business ? `the owner of a business\n${businessContext(business)}` : 'a person setting up replies for their own chats';

  const completion = await openai.chat.completions.create({
    model: settings.model,
    max_tokens: 700,
    temperature: 0.3,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          `You help ${who}\nset up their chat assistant's Knowledge Base. Reply in the language they write in (Bangla, Banglish or English). ` +
          'Ask one short question at a time about what is still missing. When they give facts, propose text to ADD to a section. ' +
          'Use only facts they gave, invent nothing, do not repeat what is saved, and never ask for passwords, keys or card numbers. ' +
          `Sections: ${sections.join(', ')} (persona = how the assistant should speak). ` +
          'Answer only with JSON: {"reply": "...", "updates": [{"section": "...", "add": "..."}]}. "updates" is [] when there is nothing to add.\n\n' +
          `SAVED NOW (long sections are cut):\n${saved}`
      },
      ...turns
    ]
  });
  recordApiCost(settings.model, completion.usage?.prompt_tokens || 0, completion.usage?.completion_tokens || 0, 'test', cachedTokensOf(completion.usage)).catch(() => {});
  const answer = readSetupAnswer(completion.choices?.[0]?.message?.content, sections);
  if (!answer.reply && !answer.updates.length) throw new CatalogError('Could not get a reply.', 502);
  return answer;
}

export function addToKnowledge(section, text) {
  if (!sectionsFor(accountProfile().accountType === 'business').includes(section)) throw new CatalogError('Invalid section.');
  const add = String(text || '').trim();
  if (!add) throw new CatalogError('There is nothing to add.');
  const current = String(getKnowledgeBase()[section] || '').trimEnd();
  if (current.includes(add)) return getKnowledgeBase();
  const next = current ? `${current}\n\n${add}` : add;
  if (next.length > limitOf(section)) throw new CatalogError('That section is full. Shorten it first.', 409);
  saveKnowledgeSection(section, next);
  return getKnowledgeBase();
}
