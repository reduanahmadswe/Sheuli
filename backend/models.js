// The chat models Sheuli may call, with OpenAI's standard-tier price in USD
// per million tokens (https://developers.openai.com/api/docs/pricing, checked
// 2026-11-30). Every call is charged to the user's credit from this table, so a
// model must be listed here before anyone can use it. Keep the choices in
// frontend/src/pages/Settings.jsx (MODEL_OPTIONS) in step.
// cachedInputPerMillion is the price of input tokens OpenAI served from its
// prompt cache (a repeated prompt start), reported as cached_tokens.
export const MODEL_PRICES = Object.freeze({
  'gpt-4o-mini': { inputPerMillion: 0.15, cachedInputPerMillion: 0.075, outputPerMillion: 0.6 },
  'gpt-4.1-mini': { inputPerMillion: 0.4, cachedInputPerMillion: 0.1, outputPerMillion: 1.6 },
  'gpt-4o': { inputPerMillion: 2.5, cachedInputPerMillion: 1.25, outputPerMillion: 10 }
});

// Cached input tokens from an OpenAI usage object (they are part of prompt_tokens).
export function cachedTokensOf(usage) {
  return usage?.prompt_tokens_details?.cached_tokens || 0;
}

export const DEFAULT_MODEL = 'gpt-4o-mini';

export function isAllowedModel(model) {
  return typeof model === 'string' && Object.hasOwn(MODEL_PRICES, model);
}

export function resolveModel(model) {
  return isAllowedModel(model) ? model : DEFAULT_MODEL;
}

export function computeCost(model, promptTokens, completionTokens, cachedTokens = 0) {
  if (!isAllowedModel(model)) throw new Error(`No price listed for model "${model}"`);
  const { inputPerMillion, cachedInputPerMillion, outputPerMillion } = MODEL_PRICES[model];
  const cached = Math.min(Math.max(cachedTokens || 0, 0), promptTokens || 0);
  const fresh = (promptTokens || 0) - cached;
  return (
    (fresh / 1_000_000) * inputPerMillion +
    (cached / 1_000_000) * cachedInputPerMillion +
    ((completionTokens || 0) / 1_000_000) * outputPerMillion
  );
}
