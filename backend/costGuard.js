// FEATURE 2: Daily API cost guard. Every OpenAI call's real token usage is
// accumulated into the `daily_costs` table (keyed by local calendar date, see
// schedule.js#getZonedDateKey), so the total naturally resets at local
// midnight. Once the configured daily limit is reached, callers must stop
// making OpenAI calls for the rest of the day (see whatsapp.js) — this module
// only tracks cost and answers "are we over the limit yet?", it never makes
// the skip decision itself.

import config from './config.js';
import logger from './logger.js';
import { getSetting, getDailyCost, addDailyCost, markCostAlertSent } from './db.js';
import { getZonedDateKey } from './schedule.js';
import { chargeCredit } from './credits.js';

export function computeCost(promptTokens, completionTokens) {
  const { inputPerMillion, outputPerMillion } = config.pricing.gpt4oMini;
  return (promptTokens / 1_000_000) * inputPerMillion + (completionTokens / 1_000_000) * outputPerMillion;
}

export function getCostLimit() {
  return Number(getSetting('costLimitDaily', config.defaults.costLimitDaily));
}

export function getTodayCost() {
  const dateKey = getZonedDateKey(new Date(), config.timezone);
  return getDailyCost(dateKey).estimatedCost;
}

export function isCostLimitReached() {
  return getTodayCost() >= getCostLimit();
}

// Call this after every OpenAI call (reply generation, daily-summary
// generation, etc.) with the real usage numbers from the API response. Marks
// limit_alert_sent the moment the running total first crosses the
// limit for the day (limit_alert_sent guards against repeat flags).
export async function recordApiCost(promptTokens, completionTokens, kind = 'chat') {
  const dateKey = getZonedDateKey(new Date(), config.timezone);
  const cost = computeCost(promptTokens, completionTokens);
  chargeCredit(cost, kind);
  const row = addDailyCost(dateKey, promptTokens || 0, completionTokens || 0, cost);

  const limit = getCostLimit();
  if (row.estimatedCost >= limit && !row.limitAlertSent) {
    markCostAlertSent(dateKey);
  }

  return row;
}

// Whisper / TTS are billed per minute / per character, not per token.
// Charged against the user's credit and counted in today's spend.
export async function recordExtraCost(cost, kind) {
  if (!(cost > 0)) return null;
  chargeCredit(cost, kind);
  const dateKey = getZonedDateKey(new Date(), config.timezone);
  return addDailyCost(dateKey, 0, 0, cost);
}

export default { recordExtraCost, computeCost, getCostLimit, getTodayCost, isCostLimitReached, recordApiCost };
