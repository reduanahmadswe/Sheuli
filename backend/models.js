// The chat models AI HELPER may call, with OpenAI's standard-tier price in USD
// per million tokens (https://developers.openai.com/api/docs/pricing, checked
// 2026-11-30). Every call is charged to the user's credit from this table, so a
// model must be listed here before anyone can use it. Keep the choices in
// frontend/src/pages/Settings.jsx (MODEL_OPTIONS) in step.
export const MODEL_PRICES = Object.freeze({
  'gpt-4o-mini': { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  'gpt-4.1-mini': { inputPerMillion: 0.4, outputPerMillion: 1.6 },
  'gpt-4o': { inputPerMillion: 2.5, outputPerMillion: 10 }
});

export const DEFAULT_MODEL = 'gpt-4o-mini';

export function isAllowedModel(model) {
  return typeof model === 'string' && Object.hasOwn(MODEL_PRICES, model);
}

export function resolveModel(model) {
  return isAllowedModel(model) ? model : DEFAULT_MODEL;
}

export function computeCost(model, promptTokens, completionTokens) {
  if (!isAllowedModel(model)) throw new Error(`No price listed for model "${model}"`);
  const { inputPerMillion, outputPerMillion } = MODEL_PRICES[model];
  return ((promptTokens || 0) / 1_000_000) * inputPerMillion + ((completionTokens || 0) / 1_000_000) * outputPerMillion;
}
