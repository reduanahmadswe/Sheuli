import { Router } from 'express';
import {
  listContacts,
  setContactFlag,
  getContact,
  clearContactMemory,
  setContactProfile,
  listFacts,
  deleteFact
} from '../db.js';
import { RELATIONSHIPS } from '../personal.js';
import { syncContactsFromWhatsApp } from '../whatsapp.js';

const router = Router();

router.get('/', (req, res) => {
  const { search = '' } = req.query;
  res.json(listContacts(search));
});

router.post('/sync', async (req, res) => {
  const result = await syncContactsFromWhatsApp();
  if (!result.ok) {
    return res.status(400).json({ error: result.error || 'Failed to sync contacts' });
  }
  return res.json(result);
});

router.patch('/:id', (req, res) => {
  const { id } = req.params;
  const { blacklisted, whitelisted, groupEnabled, groupMentionOnly, relationship, note } = req.body || {};

  if (!getContact(id)) {
    return res.status(404).json({ error: 'Contact not found' });
  }
  if (relationship !== undefined && !RELATIONSHIPS.includes(relationship)) {
    return res.status(400).json({ error: `relationship must be one of: ${RELATIONSHIPS.filter(Boolean).join(', ')} or empty` });
  }
  if (note !== undefined && typeof note !== 'string') {
    return res.status(400).json({ error: 'note must be text' });
  }

  let contact;
  if (typeof blacklisted === 'boolean') {
    contact = setContactFlag(id, 'blacklisted', blacklisted);
  }
  if (typeof whitelisted === 'boolean') {
    contact = setContactFlag(id, 'whitelisted', whitelisted);
  }
  if (typeof groupEnabled === 'boolean') {
    if (!getContact(id).is_group) return res.status(400).json({ error: 'This setting is only for WhatsApp groups.' });
    contact = setContactFlag(id, 'group_enabled', groupEnabled);
  }
  if (typeof groupMentionOnly === 'boolean') {
    if (!getContact(id).is_group) return res.status(400).json({ error: 'This setting is only for WhatsApp groups.' });
    contact = setContactFlag(id, 'group_mention_only', groupMentionOnly);
  }

  if (relationship !== undefined || note !== undefined) {
    contact = setContactProfile(id, { relationship, note: note?.replace(/\s+/g, ' ').trim().slice(0, 300) });
  }

  return res.json(contact || getContact(id));
});

// Everything the assistant knows about one contact.
router.get('/:id/profile', (req, res) => {
  const contact = getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found' });
  return res.json({ contact, facts: listFacts(contact.id) });
});

router.delete('/:id/memory/:factId', (req, res) => {
  if (!deleteFact(req.params.id, Number(req.params.factId))) {
    return res.status(404).json({ error: 'Note not found' });
  }
  return res.json({ ok: true });
});

router.post('/:id/clear-memory', (req, res) => {
  const { id } = req.params;

  if (!getContact(id)) {
    return res.status(404).json({ error: 'Contact not found' });
  }

  const contact = clearContactMemory(id);
  return res.json(contact);
});

export default router;
