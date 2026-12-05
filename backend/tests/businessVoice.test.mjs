// A business account answers as the business, never as one person's assistant,
// even before its profile is filled in. Fake OpenAI, no outside network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-voice-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  OPENAI_API_KEY: 'test',
  TENANT_MODE: '1',
  TENANT_ID: '1',
  MASTER_DB_PATH: path.join(tmp, 'master.db'),
  LOG_LEVEL: 'silent'
});

const master = await import('../master.js');
master.openMasterDb(process.env.MASTER_DB_PATH);
master.createUser({ email: 'shop@example.com', name: 'Nayeem', password: 'secret123', credit: 5, accountType: 'business' });

const db = await import('../db.js');
const { openai, generateReply } = await import('../ai.js');
const { voiceSettings } = await import('../account.js');
const { getActivitySystemInstruction } = await import('../modes.js');

db.setSetting('ownerName', 'Nayeem');
const asked = [];
let fail = false;
openai.chat.completions.create = async (request) => {
  asked.push(request);
  if (fail) throw new Error('down');
  return { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
};
const prompt = () => asked.at(-1).messages.map((m) => m.content).join('\n');
const hello = () => generateReply({ contactId: 'c1@c.us', incomingBody: 'hello', history: [], isFirstReply: true });

await runCases('business voice', {
  'a business without a saved profile still does not speak as a personal assistant': async () => {
    await hello();
    assert.doesNotMatch(prompt(), /Nayeem's assistant|personal assistant, replying/);
    assert.match(prompt(), /thank them for contacting our team/);
    assert.match(prompt(), /which product or service they need/);
  },
  'a saved business is named in the greeting': async () => {
    master.saveBusiness(1, { name: 'Rina Boutique', category: 'shop', description: '', website: '', email: '', phone: '', address: '', workingDays: ['Sun'], openTime: '09:00', closeTime: '18:00', timezone: 'Asia/Dhaka', logoUrl: '' });
    await hello();
    assert.match(prompt(), /customer assistant of Rina Boutique/);
    assert.match(prompt(), /thank them for contacting Rina Boutique/);
    assert.doesNotMatch(prompt(), /Nayeem/);
  },
  'when the AI fails the business still answers as itself': async () => {
    fail = true;
    const { reply } = await hello();
    fail = false;
    assert.match(reply, /Thank you for contacting Rina Boutique/);
  },
  'a business is never "away from the phone", but a chosen mode still applies': () => {
    const settings = voiceSettings(db.getAllSettings());
    assert.equal(getActivitySystemInstruction(null, settings), '');
    assert.match(getActivitySystemInstruction({ type: 'mode', mode: 'meeting' }, settings), /the team is in an IMPORTANT MEETING/);
  },
  'a personal account is unchanged': async () => {
    master.setAccountType(1, 'personal');
    await hello();
    assert.match(prompt(), /I'm Sheuli, Nayeem's assistant/);
  },
  'nothing personal follows the account into business, and it is all still there afterwards': async () => {
    db.setSetting('knowledge', 'My home is in Mirpur');
    db.setSetting('customInstructions', 'Tell friends I study at night');
    db.setSetting('styleSamples', ['dost ki obostha']);
    db.saveKnowledgeSection('about', 'I am a student');
    db.upsertContact({ id: 'f@c.us', name: 'Rafi' });
    db.setContactProfile('f@c.us', { relationship: 'friend', note: 'my school friend' });
    db.addFacts('f@c.us', ['Rafi borrowed money']);
    db.logMessage({ contactId: 'f@c.us', direction: 'in', body: 'tor basha kothay', status: 'received' });
    const ask = () => generateReply({ contactId: 'f@c.us', incomingBody: 'hello', history: db.getRecentConversation('f@c.us'), isFirstReply: true });
    await ask();
    assert.match(prompt(), /Mirpur/);
    assert.match(prompt(), /school friend/);

    master.setAccountType(1, 'business');
    assert.deepEqual(db.getRecentConversation('f@c.us'), []);
    await ask();
    assert.doesNotMatch(prompt(), /Mirpur|study at night|dost ki|student|close friend|school friend|borrowed|basha/);
    db.setSetting('knowledge', 'Shop opens at 10');
    await ask();
    assert.match(prompt(), /Shop opens at 10/);

    master.setAccountType(1, 'personal');
    assert.equal(db.getAllSettings().knowledge, 'My home is in Mirpur');
    assert.equal(db.getKnowledgeBase().about, 'I am a student');
  },
  'the owner can bring personal settings into the business, without overwriting': () => {
    master.setAccountType(1, 'business');
    assert.ok(db.copyPersonalProfile() > 0);
    assert.equal(db.getAllSettings().knowledge, 'Shop opens at 10');
    assert.equal(db.getAllSettings().customInstructions, 'Tell friends I study at night');
    assert.equal(db.getKnowledgeBase().about, 'I am a student');
  },
  'asking what there is gets a summary of the whole product list': async () => {
    const { catalogContext } = await import('../productSearch.js');
    const list = [
      { name: 'Silk Saree', price: 2500, category: 'Saree', inStock: true },
      { name: 'Cotton Saree', price: 900, category: 'Saree', inStock: true },
      { name: 'Eid Panjabi', price: 1500, category: 'Panjabi', inStock: true }
    ];
    for (const message of ['ki ki ache?', 'apnader ki ki product ache', 'আপনাদের কি কি আছে?', 'what do you have?', 'product list den']) {
      const context = catalogContext(list, { message });
      assert.match(context, /PRODUCT LIST SUMMARY/, message);
      assert.match(context, /Saree \(2, ৳900–৳2,500\)/, message);
    }
    assert.match(catalogContext(list, { message: 'panjabi ki ki ache' }), /PRODUCTS matching/);
  }
});
