// Which kind of account this bot belongs to. In SaaS mode it is read from the
// master DB on each use, so a change on the Account page applies at once.
// Single-user mode is always a personal account.
import config from './config.js';
import logger from './logger.js';
import { openMasterDb, getUserById, getBusiness } from './master.js';
import { setMoneyCurrency } from './productSearch.js';

const enabled = Boolean(config.tenantMode && config.tenantId && config.masterDbPath);

// Who a reply speaks for. A business account is the business itself (even
// before its profile is filled in), never one person's assistant.
export function replyVoice(settings, profile = accountProfile()) {
  if (profile.accountType !== 'business') return { isBusiness: false, business: null, owner: settings.effectiveOwnerName };
  const business = profile.business?.name ? profile.business : null;
  return { isBusiness: true, business, owner: business?.name || 'our team', since: profile.since };
}

// Settings as the mode and calendar notes should see them: a business is a
// team, not a named person who is away from their phone.
export function voiceSettings(settings, profile = accountProfile()) {
  if (profile.accountType !== 'business') return settings;
  // Calendar entries are one person's: customers hear free or busy at most.
  return {
    ...settings,
    isBusiness: true,
    effectiveOwnerName: 'the team',
    calendarPrivacy: settings.calendarPrivacy === 'public' ? 'busy' : settings.calendarPrivacy,
    calendarShareTitle: false,
    calendarShareLocation: false
  };
}

export function accountProfile() {
  if (!enabled) return { accountType: 'personal', business: null };
  try {
    openMasterDb(config.masterDbPath);
    const user = getUserById(config.tenantId);
    if (user?.account_type !== 'business') return { accountType: 'personal', business: null };
    const business = getBusiness(config.tenantId);
    setMoneyCurrency(business?.currency);
    return { accountType: 'business', business, since: user.type_changed_at || null };
  } catch (err) {
    logger.warn({ err: err.message }, 'Could not read the account profile');
    return { accountType: 'personal', business: null };
  }
}
