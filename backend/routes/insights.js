import { Router } from 'express';
import config from '../config.js';
import { getInsights, getDb } from '../db.js';
import { accountProfile } from '../account.js';
import { moneyRates } from '../billing.js';
import { getZonedDateKey } from '../schedule.js';

const router = Router();
const RANGES = [7, 30, 90];

// Business email per local day: what arrived and what was answered.
function emailPerDay(perDay) {
  const days = new Map(perDay.map((d) => [d.day, { day: d.day, received: 0, replied: 0 }]));
  const rows = getDb()
    .prepare("SELECT status, received_at AS received, updated_at AS updated FROM email_messages WHERE status NOT IN ('blocked', 'skipped') AND updated_at >= datetime('now', ?)")
    .all(`-${perDay.length + 1} days`);
  const dayOf = (iso) => days.get(getZonedDateKey(new Date(iso), config.timezone));
  for (const row of rows) {
    const arrived = dayOf(row.received);
    if (arrived) arrived.received += 1;
    if (row.status !== 'sent') continue;
    const answered = dayOf(`${row.updated.replace(' ', 'T')}Z`);
    if (answered) answered.replied += 1;
  }
  return [...days.values()];
}

router.get('/', (req, res) => {
  const days = RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const data = getInsights(days);
  const business = accountProfile().accountType === 'business';
  res.json({ timezone: config.timezone, ...data, email: business ? emailPerDay(data.perDay) : null, rates: moneyRates() });
});

export default router;
