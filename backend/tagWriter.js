// "Suggest tags" on the product form: a few search words customers might use.
import { openai } from './ai.js';
import { getAllSettings } from './db.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { cachedTokensOf } from './models.js';
import { CatalogError } from './sheetParse.js';

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export async function suggestTags(input = {}) {
  const facts = [
    ['Name', clean(input.name, 150)],
    ['Category', clean(input.category, 60)],
    ['Brand', clean(input.brand, 60)],
    ['Description', clean(input.description, 500)]
  ].filter(([, v]) => v);
  if (!clean(input.name, 150)) throw new CatalogError('Product name is required.');
  if (!hasCredit()) throw new CatalogError('You need points to use AI.', 402);
  if (isCostLimitReached()) throw new CatalogError('Today’s AI limit is reached. Try again tomorrow.', 429);
  const { model } = getAllSettings();
  const completion = await openai.chat.completions.create({
    model,
    max_tokens: 120,
    temperature: 0.4,
    messages: [
      {
        role: 'system',
        content:
          'Give up to 8 short search tags for this product, as customers in Bangladesh would type them: mix English, Banglish and Bangla. ' +
          'Use only what is given. Answer with the tags only, separated by commas.'
      },
      { role: 'user', content: facts.map(([k, v]) => `${k}: ${v}`).join('\n') }
    ]
  });
  recordApiCost(model, completion.usage?.prompt_tokens || 0, completion.usage?.completion_tokens || 0, 'test', cachedTokensOf(completion.usage)).catch(() => {});
  const tags = (completion.choices?.[0]?.message?.content || '')
    .split(/[,\n]/)
    .map((t) => t.replace(/^[\s\-*#\d.)"']+|[\s"'.]+$/g, '').slice(0, 30))
    .filter(Boolean);
  return [...new Set(tags)].slice(0, 8);
}
