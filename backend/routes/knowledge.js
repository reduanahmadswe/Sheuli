import { Router } from 'express';
import { getKnowledgeBase, saveKnowledgeSection } from '../db.js';
import { KB_SECTIONS } from '../knowledgeBase.js';
import { writePersona } from '../personaWriter.js';
import { createThrottle } from '../conversation.js';
import { CatalogError } from '../sheetParse.js';
import { handle } from './shared.js';

const router = Router();
const allowGenerate = createThrottle(15000);

router.get('/', handle(() => getKnowledgeBase()));

router.post('/persona/generate', handle(async () => {
  if (!allowGenerate('persona')) throw new CatalogError('Wait a moment before the next try.', 429);
  return { persona: await writePersona() };
}));

router.put('/:section', handle((req) => {
  const { section } = req.params;
  if (!KB_SECTIONS.includes(section)) throw new CatalogError('Invalid section.');
  saveKnowledgeSection(section, req.body?.content);
  return getKnowledgeBase();
}));

export default router;
