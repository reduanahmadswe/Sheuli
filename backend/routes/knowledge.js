import { Router } from 'express';
import { getKnowledgeBase, saveKnowledgeSection } from '../db.js';
import { sectionsFor } from '../knowledgeBase.js';
import { accountProfile } from '../account.js';
import { writePersona } from '../personaWriter.js';
import { setupChat, addToKnowledge } from '../setupAssistant.js';
import { createThrottle } from '../conversation.js';
import { CatalogError } from '../sheetParse.js';
import { handle } from './shared.js';

const router = Router();
const allowGenerate = createThrottle(15000);
const allowSetup = createThrottle(2000);

router.get('/', handle(() => getKnowledgeBase()));

router.post('/persona/generate', handle(async () => {
  if (!allowGenerate('persona')) throw new CatalogError('Wait a moment before the next try.', 429);
  return { persona: await writePersona() };
}));

router.post('/setup', handle((req) => {
  if (!allowSetup('setup')) throw new CatalogError('Wait a moment before the next try.', 429);
  return setupChat(req.body?.messages);
}));

router.post('/:section/add', handle((req) => addToKnowledge(req.params.section, req.body?.text)));

router.put('/:section', handle((req) => {
  const { section } = req.params;
  if (!sectionsFor(accountProfile().accountType === 'business').includes(section)) throw new CatalogError('Invalid section.');
  saveKnowledgeSection(section, req.body?.content);
  return getKnowledgeBase();
}));

export default router;
