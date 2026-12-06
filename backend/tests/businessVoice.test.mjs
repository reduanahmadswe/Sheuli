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
    db.saveKnowledgeSection('persona', 'Speak softly');
    db.saveKnowledgeSection('about', 'ignored on a personal account');
    assert.equal(db.getKnowledgeBase().about, '');
    const { addToKnowledge, readSetupAnswer } = await import('../setupAssistant.js');
    assert.throws(() => addToKnowledge('about', 'x'), /Invalid section/);
    assert.deepEqual(readSetupAnswer('{"reply":"ok","updates":[{"section":"faq","add":"a"},{"section":"persona","add":"b"}]}', ['persona']).updates, [{ section: 'persona', add: 'b' }]);
    // Older shop text already stored for a personal account stays, but is never used.
    db.getDb().prepare("INSERT INTO knowledge_base (section, content) VALUES ('me.about', 'I am a student')").run();
    db.upsertContact({ id: 'f@c.us', name: 'Rafi' });
    db.setContactProfile('f@c.us', { relationship: 'friend', note: 'my school friend' });
    db.addFacts('f@c.us', ['Rafi borrowed money']);
    db.logMessage({ contactId: 'f@c.us', direction: 'in', body: 'tor basha kothay', status: 'received' });
    const ask = () => generateReply({ contactId: 'f@c.us', incomingBody: 'hello', history: db.getRecentConversation('f@c.us'), isFirstReply: true });
    await ask();
    assert.match(prompt(), /Mirpur/);
    assert.match(prompt(), /school friend/);
    assert.match(prompt(), /Speak softly/);
    assert.doesNotMatch(prompt(), /I am a student/);

    master.setAccountType(1, 'business');
    assert.deepEqual(db.getRecentConversation('f@c.us'), []);
    await ask();
    assert.doesNotMatch(prompt(), /Mirpur|study at night|dost ki|student|close friend|school friend|borrowed|basha/);
    db.setSetting('knowledge', 'Shop opens at 10');
    await ask();
    assert.match(prompt(), /Shop opens at 10/);

    master.setAccountType(1, 'personal');
    assert.equal(db.getAllSettings().knowledge, 'My home is in Mirpur');
    assert.equal(db.getKnowledgeBase().about, '');
    assert.equal(db.getKnowledgeBase().persona, 'Speak softly');
    assert.equal(db.getDb().prepare("SELECT content FROM knowledge_base WHERE section = 'me.about'").get().content, 'I am a student');
  },
  'the owner can bring personal settings into the business, without overwriting': () => {
    master.setAccountType(1, 'business');
    assert.ok(db.copyPersonalProfile() > 0);
    assert.equal(db.getAllSettings().knowledge, 'Shop opens at 10');
    assert.equal(db.getAllSettings().customInstructions, 'Tell friends I study at night');
    assert.equal(db.getKnowledgeBase().about, 'I am a student');
  },
  'delivery settings reach every reply, even with no products and in a test chat': async () => {
    const orders = await import('../orders.js');
    orders.saveOrderSettings({ delivery: { area: 'Dhaka', inside: '60', outside: '১২০', time: '2-3 days' }, rules: 'Advance 200 taka outside Dhaka' });
    await generateReply({ contactId: 'test-chat', incomingBody: 'delivery charge koto?', history: [], allowOrders: false });
    assert.match(prompt(), /inside Dhaka ৳60, outside Dhaka ৳120/);
    assert.match(prompt(), /Delivery time: 2-3 days/);
    assert.match(prompt(), /Advance 200 taka/);
    assert.match(prompt(), /write the whole reply in Banglish/);
    assert.throws(() => orders.saveOrderSettings({ delivery: { inside: 'free' } }), /number/);
  },
  'each message is answered in its own language': async () => {
    const { detectLanguageHint } = await import('../ai.js');
    for (const text of ['delivery charge koto', 'dhaka te koto', 'price koto bhai', 'order korte chai']) assert.equal(detectLanguageHint(text), 'banglish', text);
    for (const text of ['what is the delivery charge?', 'hello', 'I want to order', 'is it in stock']) assert.equal(detectLanguageHint(text), 'english', text);
    assert.equal(detectLanguageHint('ডেলিভারি চার্জ কত?'), 'bangla');
  },
  'an order adds the right delivery charge and the invoice follows by itself': async () => {
    const orders = await import('../orders.js');
    const { saveProduct } = await import('../productStore.js');
    const { autoInvoice } = await import('../invoices.js');
    saveProduct({ name: 'Silk Saree', description: 'red', price: 1000, stock: 5 });
    orders.saveOrderSettings({ enabled: true, collect: { name: true, phone: false, address: true } });
    const chat = 'buyer@c.us';
    db.upsertContact({ id: chat, name: 'Mina' });
    const say = (body) => db.logMessage({ contactId: chat, direction: 'in', body, status: 'received' });
    const run = (name, args) => orders.runOrderTool(name, args, { contactId: chat, contactName: 'Mina', turn: orders.latestIncomingId(chat) });
    say('saree nibo');
    const first = run('update_order', { items: [{ product: 'Silk Saree', quantity: 2 }], name: 'Mina', address: 'Sylhet' });
    assert.equal(first.status, 'incomplete');
    assert.match(first.missing.join(), /inside or outside Dhaka/);
    const ready = run('update_order', { delivery_area: 'outside' });
    assert.match(ready.summary, /Delivery charge: ৳120\nTotal: ৳2,120/);
    say('yes');
    const placed = run('confirm_order', {});
    assert.equal(placed.total, '৳2,120');
    const sent = [];
    const invoice = await autoInvoice(placed.orderId, { contactId: chat, language: 'bangla', deliver: async (text) => sent.push(text) });
    assert.equal(invoice.total, 2120);
    assert.match(sent[0], /ডেলিভারি চার্জ: ৳120[\s\S]*সর্বমোট: ৳2,120/);
    orders.saveOrderSettings({ autoInvoice: false });
    assert.equal(await autoInvoice(placed.orderId, { contactId: chat, deliver: async () => sent.push('x') }), null);
    assert.equal(sent.length, 1);
  },
  'a business that was already set up keeps its shared information once': () => {
    db.getDb().prepare("DELETE FROM settings WHERE key = 'profileSplit' OR key LIKE 'biz.%'").run();
    db.getDb().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('knowledge', 'Delivery 60 taka'), ('customInstructions', 'private')").run();
    assert.ok(db.adoptEarlierProfile({ accountType: 'business', since: null }) > 0);
    assert.equal(db.getAllSettings().knowledge, 'Delivery 60 taka');
    assert.equal(db.getAllSettings().customInstructions, '');
    assert.equal(db.adoptEarlierProfile({ accountType: 'business', since: null }), 0);
  },
  'photos go with a reply only where they can be sent, and video is refused': async () => {
    const { saveProduct, saveImage } = await import('../productStore.js');
    const { takePhotos } = await import('../shop.js');
    const { listProducts } = await import('../catalog.js');
    const media = await import('../media.js');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
    const image = saveImage(jpeg);
    saveProduct({ name: 'Cotton Panjabi', description: 'white', price: 900, stock: 3, images: [image] });
    await generateReply({ contactId: 'test-chat', incomingBody: 'panjabi er chobi dekhan', history: [], allowOrders: false, canPhoto: true });
    assert.match(prompt(), /Cotton Panjabi \| ৳900[^\n]*has photo/);
    assert.match(prompt(), /\[\[PHOTO: exact product name\]\]/);
    await generateReply({ contactId: 'test-chat', incomingBody: 'panjabi er chobi dekhan', history: [], allowOrders: false });
    assert.doesNotMatch(prompt(), /has photo|\[\[PHOTO/);
    const shown = takePhotos('Ei je.\n[[PHOTO: cotton panjabi]]\n[Photo: Nothing — ৳1]', listProducts());
    assert.equal(shown.reply, 'Ei je.');
    assert.deepEqual(shown.photos, [{ file: image, caption: 'Cotton Panjabi — ৳900' }]);
    assert.equal(media.loadAttachment(image).kind, 'image');
    const video = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(8), Buffer.from('vide')]);
    assert.throws(() => media.saveMedia(video), /photo/);
    assert.equal(media.saveMedia(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(32)])).kind, 'audio');
  },
  'the welcome photo or voice is sent to someone new': async () => {
    const media = await import('../media.js');
    const { registerPlatform } = await import('../platforms/registry.js');
    const { receiveMessage, setPipelineTiming } = await import('../pipeline.js');
    const sent = [];
    registerPlatform({
      platform: 'telegram',
      isConnected: () => true,
      isPaused: () => false,
      refuses: () => null,
      startTyping: async () => Object.assign(async () => {}, { resume: async () => {} }),
      react: async () => {},
      sendReply: async (_, text) => sent.push(text),
      sendMedia: async (_, file) => sent.push(`${file.kind}:${file.mimetype}`),
      contactIds: async (id) => [id],
      notifyOwner: async () => {}
    });
    setPipelineTiming({ sleep: async () => {}, burstDelay: () => 0 });
    const clip = media.saveMedia(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(32)]));
    db.setSetting('welcomeMessage', 'Welcome!');
    db.setSetting('welcomeMedia', clip.file);
    db.setSetting('mergeWindowSeconds', 0);
    db.setSetting('autoReplyEnabled', true);
    await receiveMessage({ chatId: 'tg:555', contactName: 'New', content: 'hello there, what do you sell?' });
    for (let i = 0; i < 200 && sent.length < 3; i += 1) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(sent.slice(0, 2), ['Welcome!', 'audio:audio/ogg']);
    assert.ok(db.contactHasMedia('tg:555', clip.file));
    db.setSetting('welcomeMedia', '');
    db.setSetting('welcomeMessage', '');
  },
  'the invoice can go as a PDF, and falls back to text without a browser': async () => {
    const { invoiceAttachment, invoiceHtml, setPdfRenderer } = await import('../invoicePdf.js');
    const { createInvoice, invoiceCaption, getInvoiceSettings, saveInvoiceSettings } = await import('../invoices.js');
    const invoice = createInvoice({ customer: { name: '<b>Mina</b>' }, items: [{ name: 'Saree', quantity: 2, rate: 1000 }], delivery: 120 });
    const html = invoiceHtml(invoice, getInvoiceSettings(), { name: 'Rina Boutique' }, 'bangla');
    assert.match(html, /সর্বমোট[\s\S]*৳2,120/);
    assert.ok(!html.includes('<b>Mina'));
    setPdfRenderer(async () => Buffer.from('%PDF-1.4 test'));
    const file = await invoiceAttachment(invoice, getInvoiceSettings(), { caption: invoiceCaption(invoice) });
    assert.deepEqual([file.kind, file.mimetype, file.filename], ['document', 'application/pdf', `${invoice.number}.pdf`]);
    assert.match(file.caption, /Total: ৳2,120/);
    assert.equal(await invoiceAttachment(invoice, saveInvoiceSettings({ pdf: false })), null);
    saveInvoiceSettings({ pdf: true });
    setPdfRenderer(async () => { throw new Error('no browser'); });
    assert.equal(await invoiceAttachment(invoice, getInvoiceSettings()), null);
    setPdfRenderer(null);
  },
  'tags are suggested from what the owner typed': async () => {
    const { suggestTags } = await import('../tagWriter.js');
    const create = openai.chat.completions.create;
    openai.chat.completions.create = async () => ({ choices: [{ message: { content: '1. saree, শাড়ি,\n- cotton saree, saree' } }], usage: {} });
    assert.deepEqual(await suggestTags({ name: 'Cotton Saree' }), ['saree', 'শাড়ি', 'cotton saree']);
    await assert.rejects(() => suggestTags({}), /name/);
    openai.chat.completions.create = create;
  },
  'a business chooses its currency and page link': async () => {
    const { validateBusiness } = await import('../business.js');
    const input = { name: 'Rina Boutique', category: 'clothing', workingDays: ['Sun'], currency: 'usd', slug: 'Rina-Shop' };
    const { value } = validateBusiness(input);
    assert.deepEqual([value.currency, value.slug], ['USD', 'rina-shop']);
    assert.match(validateBusiness({ ...input, slug: 'a b' }).error, /page link/);
    assert.match(validateBusiness({ ...input, currency: 'XYZ' }).error, /currency/);
    master.saveBusiness(1, value);
    assert.equal(master.getBusinessOwnerBySlug('rina-shop'), 1);
    assert.ok(master.slugTaken('rina-shop', 2));
    const { accountProfile } = await import('../account.js');
    const { money } = await import('../productSearch.js');
    accountProfile();
    assert.equal(money(12.5), '$12.5');
    master.saveBusiness(1, { ...value, currency: 'BDT' });
    accountProfile();
    assert.equal(money(10), '৳10');
  },
  'deleting a business erases its data and leaves the personal side': async () => {
    const { purgeBusinessData } = await import('../businessRemoval.js');
    const Database = (await import('better-sqlite3')).default;
    const dir = fs.mkdtempSync(path.join(tmp, 'gone-'));
    fs.mkdirSync(path.join(dir, 'data', 'product-images'), { recursive: true });
    const own = new Database(path.join(dir, 'data', 'sheuli.db'));
    own.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE products (id INTEGER); CREATE TABLE contacts (id TEXT);
      CREATE TABLE knowledge_base (section TEXT, content TEXT);
      INSERT INTO settings VALUES ('biz.knowledge', 'shop'), ('orderSettings', '{}'), ('knowledge', 'mine');
      INSERT INTO products VALUES (1); INSERT INTO contacts VALUES ('a'); INSERT INTO knowledge_base VALUES ('faq', 'shop'), ('me.faq', 'mine');`);
    own.close();
    purgeBusinessData(dir);
    const after = new Database(path.join(dir, 'data', 'sheuli.db'));
    assert.deepEqual(after.prepare('SELECT key FROM settings').all().map((r) => r.key), ['knowledge']);
    assert.deepEqual(after.prepare('SELECT section FROM knowledge_base').all().map((r) => r.section), ['me.faq']);
    assert.equal(after.prepare('SELECT COUNT(*) AS n FROM products').get().n, 0);
    assert.equal(after.prepare('SELECT COUNT(*) AS n FROM contacts').get().n, 1);
    after.close();
    assert.ok(!fs.existsSync(path.join(dir, 'data', 'product-images')));
  },
  'the Setup Assistant only ever adds to the Knowledge Base': async () => {
    const { readSetupAnswer, addToKnowledge, setupChat } = await import('../setupAssistant.js');
    const answer = readSetupAnswer('{"reply":"ok","updates":[{"section":"faq","add":"Open 10-6"},{"section":"hack","add":"x"},{"section":"about","add":" "}]}');
    assert.deepEqual(answer.updates, [{ section: 'faq', add: 'Open 10-6' }]);
    assert.deepEqual(readSetupAnswer('plain words'), { reply: 'plain words', updates: [] });

    db.saveKnowledgeSection('faq', 'Q: old');
    assert.equal(addToKnowledge('faq', 'Open 10-6').faq, 'Q: old\n\nOpen 10-6');
    assert.equal(addToKnowledge('faq', 'Open 10-6').faq, 'Q: old\n\nOpen 10-6');
    assert.throws(() => addToKnowledge('faq', 'x'.repeat(6000)), /full/);
    assert.equal(db.getKnowledgeBase().faq, 'Q: old\n\nOpen 10-6');

    await assert.rejects(() => setupChat([]), /Write a message first/);
    await setupChat([{ from: 'you', text: 'we sell sarees' }]);
    assert.match(prompt(), /Q: old/);
    assert.equal(asked.at(-1).response_format.type, 'json_object');
    db.saveKnowledgeSection('faq', '');
  },
  'photo matching can be strict or off': async () => {
    const { imagePrompt } = await import('../ai.js');
    assert.match(imagePrompt('WhatsApp', '', ['Silk Saree'], 'strict'), /only when type, colour and pattern all match/);
    assert.match(imagePrompt('WhatsApp', '', ['Silk Saree']), /looks like[\s\S]*Silk Saree/);
    const off = imagePrompt('WhatsApp', '', ['Silk Saree'], 'off');
    assert.doesNotMatch(off, /Silk Saree/);
    assert.match(off, /do not guess which product/);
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
