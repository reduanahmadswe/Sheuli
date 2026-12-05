// "Generate with AI" on the Knowledge Base page: a persona written from what
// the owner has already saved. Nothing is saved until the owner presses Save.
import { openai } from './ai.js';
import { getAllSettings, getKnowledgeBase } from './db.js';
import { accountProfile } from './account.js';
import { businessContext } from './business.js';
import { listProducts } from './catalog.js';
import { selectKnowledge, MAX_PERSONA } from './knowledgeBase.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { cachedTokensOf } from './models.js';
import { CatalogError } from './sheetParse.js';

export async function writePersona() {
  if (!hasCredit()) throw new CatalogError('You need points to use AI.', 402);
  if (isCostLimitReached()) throw new CatalogError('Today’s AI limit is reached. Try again tomorrow.', 429);
  const settings = getAllSettings();
  const { business } = accountProfile();
  const kb = getKnowledgeBase();
  const facts = [
    business ? businessContext(business) : '',
    selectKnowledge({ ...kb, persona: '' }, '', settings.knowledge, 2000),
    listProducts().slice(0, 30).map((p) => p.name).join(', ')
  ].filter(Boolean).join('\n\n');

  const completion = await openai.chat.completions.create({
    model: settings.model,
    max_tokens: 450,
    temperature: 0.6,
    messages: [
      {
        role: 'system',
        content:
          'Write instructions for a customer chat assistant of this business, starting "You are". Cover its role, tone, how to help someone buy, ' +
          'and what it must not discuss. Use only the facts given and invent no prices or promises. Plain text, under 250 words.'
      },
      { role: 'user', content: facts || 'No details saved yet. Write a general shop assistant persona.' }
    ]
  });
  recordApiCost(settings.model, completion.usage?.prompt_tokens || 0, completion.usage?.completion_tokens || 0, 'test', cachedTokensOf(completion.usage)).catch(() => {});
  return (completion.choices?.[0]?.message?.content || '').trim().slice(0, MAX_PERSONA);
}
