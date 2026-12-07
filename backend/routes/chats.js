import { Router } from 'express';
import { getChats, getContactMessages, getContact, markContactRead, contactHasMedia } from '../db.js';
import { mediaKind, mediaPath } from '../media.js';
import { sendFromDashboard } from '../pipeline.js';
import { classifyChatId } from '../chatFilter.js';
import { platformOf, isPrivateTelegramId, parseMetaContactId, parseWidgetContactId } from '../platforms/ids.js';
import { cleanMessage } from './messageText.js';

const router = Router();

router.get('/', (req, res) => {
  const { search = '' } = req.query;
  res.json(getChats(search));
});

router.get('/:contactId/messages', (req, res) => {
  const { contactId } = req.params;
  const { before, limit } = req.query;

  if (!getContact(contactId)) {
    return res.status(404).json({ error: 'Contact not found' });
  }

  const messages = getContactMessages(contactId, {
    limit: limit ? Number(limit) : 50,
    beforeId: before ? Number(before) : undefined
  });
  return res.json(messages);
});

router.get('/:contactId/photos/:file', (req, res) => {
  const { contactId, file } = req.params;
  const found = parseWidgetContactId(contactId) && mediaKind(file) === 'image' && contactHasMedia(contactId, file) && mediaPath(file);
  if (!found) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  return res.sendFile(found, { dotfiles: 'allow' });
});

// The owner writing to a contact from the dashboard.
router.post('/:contactId/send', async (req, res) => {
  const { contactId } = req.params;
  const platform = platformOf(contactId);
  const individual =
    platform === 'widget' ? Boolean(parseWidgetContactId(contactId)) : platform === 'telegram' ? isPrivateTelegramId(contactId) : platform === 'whatsapp' ? (!classifyChatId(contactId) || (contactId.endsWith('@g.us') && Boolean(getContact(contactId)?.is_group))) : Boolean(parseMetaContactId(contactId));
  if (!getContact(contactId) || !individual) {
    return res.status(404).json({ error: 'Contact not found' });
  }
  const text = cleanMessage(req.body?.text);
  if (!text) return res.status(400).json({ error: 'Message must be 1 to 2000 characters' });

  const result = await sendFromDashboard(contactId, text);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ ok: true });
});

router.post('/:contactId/read', (req, res) => {
  const { contactId } = req.params;

  if (!getContact(contactId)) {
    return res.status(404).json({ error: 'Contact not found' });
  }

  markContactRead(contactId);
  return res.json({ ok: true });
});

export default router;
