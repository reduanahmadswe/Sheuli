// The Invoices page (business accounts).
import { Router } from 'express';
import { listInvoices, createInvoice, deleteInvoice, sendInvoice, draftFromOrder, getInvoiceSettings, saveInvoiceSettings, invoiceCaption } from '../invoices.js';
import { sendFromDashboard, sendFileFromDashboard } from '../pipeline.js';
import { invoiceAttachment } from '../invoicePdf.js';
import { detectLanguageHint } from '../ai.js';
import { getDb, getRecentConversation } from '../db.js';
import { accountProfile } from '../account.js';
import { listProducts } from '../catalog.js';
import { CatalogError } from '../sheetParse.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
router.use(businessOnly);

const idOf = (value) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new CatalogError('Not found.', 404);
  return id;
};

const view = () => ({
  invoices: listInvoices(),
  settings: getInvoiceSettings(),
  business: accountProfile().business,
  products: listProducts().slice(0, 500).map((p) => ({ name: p.name, price: p.price })),
  contacts: getDb()
    .prepare('SELECT id, name, number FROM contacts WHERE is_group = 0 ORDER BY last_message_at DESC LIMIT 200')
    .all()
});

router.get('/', handle(() => view()));
router.get('/from-order/:id', handle((req) => draftFromOrder(idOf(req.params.id))));
router.put('/settings', handle((req) => {
  saveInvoiceSettings(req.body || {});
  return view();
}));
router.post('/', handle((req) => ({ invoice: createInvoice(req.body || {}), ...view() })));
router.post('/:id/send', handle(async (req) => {
  // As a PDF where the chat can take one, otherwise as text.
  await sendInvoice(idOf(req.params.id), req.body?.contactId, async (to, text, invoice) => {
    const last = getRecentConversation(to, 10).reverse().find((m) => m.direction === 'in');
    const language = last ? detectLanguageHint(last.body) : 'english';
    const pdf = await invoiceAttachment(invoice, getInvoiceSettings(), { language, caption: invoiceCaption(invoice, language) });
    const sent = pdf ? await sendFileFromDashboard(to, pdf, text) : { ok: false };
    return sent.ok ? sent : sendFromDashboard(to, text);
  });
  return view();
}));
router.delete('/:id', handle((req) => {
  deleteInvoice(idOf(req.params.id));
  return view();
}));

export default router;
