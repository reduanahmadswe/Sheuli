// Which kind of account this bot belongs to. In SaaS mode it is read from the
// master DB on each use, so a change on the Account page applies at once.
// Single-user mode is always a personal account.
import config from './config.js';
import logger from './logger.js';
import { openMasterDb, getUserById, getBusiness } from './master.js';

const enabled = Boolean(config.tenantMode && config.tenantId && config.masterDbPath);

export function accountProfile() {
  if (!enabled) return { accountType: 'personal', business: null };
  try {
    openMasterDb(config.masterDbPath);
    const user = getUserById(config.tenantId);
    if (user?.account_type !== 'business') return { accountType: 'personal', business: null };
    return { accountType: 'business', business: getBusiness(config.tenantId) };
  } catch (err) {
    logger.warn({ err: err.message }, 'Could not read the account profile');
    return { accountType: 'personal', business: null };
  }
}
