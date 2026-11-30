// Replies waiting for the owner's approval.
import { Router } from 'express';
import { listDrafts, discardDraft } from '../db.js';
import { sendDraft } from '../whatsapp.js';
import { cleanMessage } from './messageText.js';

const router = Router();

router.get('/', (req, res) => {
  res.json(listDrafts());
});

router.post('/:id/send', async (req, res) => {
  // No text means "send it as written".
  const text = req.body?.text === undefined ? undefined : cleanMessage(req.body.text);
  if (text === null) return res.status(400).json({ error: 'Message must be 1 to 2000 characters' });

  const result = await sendDraft(Number(req.params.id), text);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  if (!discardDraft(Number(req.params.id))) return res.status(404).json({ error: 'Draft not found' });
  req.app.get('io')?.emit('drafts:updated');
  return res.json({ ok: true });
});

export default router;
