import { Router } from 'express';
import { listReminders, deleteReminder } from '../db.js';

const router = Router();

router.get('/', (req, res) => {
  res.json(listReminders());
});

router.delete('/:id', (req, res) => {
  if (!deleteReminder(Number(req.params.id))) return res.status(404).json({ error: 'Reminder not found' });
  req.app.get('io')?.emit('reminders:updated');
  return res.json({ ok: true });
});

export default router;
