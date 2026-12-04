// Chats the assistant could not answer, and chats the owner took over (handoff.js).
import { Router } from 'express';
import { listHandoffs, setTakenOver, clearNeedsOwner } from '../handoff.js';

const router = Router();

router.get('/', (req, res) => res.json({ chats: listHandoffs() }));

// { on: true } takes the chat over (the AI stays quiet); false hands it back.
router.post('/takeover', (req, res) => {
  const contact = setTakenOver(String(req.body?.contactId || ''), Boolean(req.body?.on));
  if (!contact) return res.status(404).json({ error: 'Contact not found' });
  req.app.get('io')?.emit('handoff:updated', { contactId: contact.id });
  return res.json({ ok: true, aiPaused: Boolean(contact.ai_paused) });
});

// "Done": the owner dealt with it some other way.
router.post('/resolve', (req, res) => {
  clearNeedsOwner(String(req.body?.contactId || ''));
  req.app.get('io')?.emit('handoff:updated', {});
  return res.json({ ok: true });
});

export default router;
