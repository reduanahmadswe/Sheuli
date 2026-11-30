import { Router } from 'express';
import config from '../config.js';
import { getInsights } from '../db.js';

const router = Router();
const RANGES = [7, 30, 90];

router.get('/', (req, res) => {
  const days = RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  res.json({ timezone: config.timezone, ...getInsights(days) });
});

export default router;
