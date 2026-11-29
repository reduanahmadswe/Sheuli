// Per-user credit balance for SaaS mode. In single-user mode (no gateway)
// there is no credit system: everything is allowed and nothing is charged.
import config from './config.js';
import logger from './logger.js';
import { openMasterDb, getBalance, chargeUsage } from './master.js';

const enabled = config.tenantMode && config.tenantId && config.masterDbPath;
if (enabled) openMasterDb(config.masterDbPath);

export function creditsEnabled() {
  return Boolean(enabled);
}

export function hasCredit() {
  if (!enabled) return true;
  try {
    return getBalance(config.tenantId) > 0;
  } catch (err) {
    logger.warn({ err: err.message }, 'Credit check failed — blocking AI call to be safe');
    return false;
  }
}

export function chargeCredit(cost, kind = 'chat') {
  if (!enabled || !(cost > 0)) return;
  try {
    chargeUsage(config.tenantId, cost, kind);
  } catch (err) {
    logger.error({ err: err.message, cost, kind }, 'Failed to charge credit');
  }
}

export function getCreditBalance() {
  if (!enabled) return null;
  try {
    return getBalance(config.tenantId);
  } catch {
    return null;
  }
}

export default { creditsEnabled, hasCredit, chargeCredit, getCreditBalance };
