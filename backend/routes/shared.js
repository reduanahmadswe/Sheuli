// Shared by the product and order routes.
import logger from '../logger.js';
import { accountProfile } from '../account.js';
import { CatalogError } from '../sheetParse.js';

export function businessOnly(req, res, next) {
  if (accountProfile().accountType !== 'business') return res.status(403).json({ error: 'Switch to a business account first.' });
  return next();
}

export const handle = (task) => async (req, res) => {
  try {
    res.json(await task(req));
  } catch (err) {
    if (err instanceof CatalogError) return res.status(err.status).json({ error: err.message });
    logger.error({ err: err?.message || String(err) }, 'Shop request failed');
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
};
