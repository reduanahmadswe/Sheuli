// The Orders page (business accounts) and what the assistant collects.
import { Router } from 'express';
import { listOrders, countOrders, changeOrder, addOrderToSheet, getOrderSettings, saveOrderSettings } from '../orders.js';
import { notifyCustomer } from '../orderNotify.js';
import { countProducts, getSource, sheetsService } from '../catalog.js';
import { CatalogError } from '../sheetParse.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
router.use(businessOnly);

const settingsView = () => ({
  settings: getOrderSettings(),
  productCount: countProducts(),
  sheet: { selected: getSource()?.type === 'sheet', canWrite: sheetsService().canWrite() }
});

const orderId = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw new CatalogError('Order not found.', 404);
  return id;
};

router.get('/', handle((req) => {
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  return { orders: listOrders({ status: String(req.query.status || ''), offset }), counts: countOrders() };
}));

router.get('/settings', handle(() => settingsView()));
router.put('/settings', handle((req) => {
  saveOrderSettings(req.body || {});
  return settingsView();
}));

// Status, courier and tracking number. The customer is told in their own chat
// when the setting is on, or when `notify` says so for this one change.
router.patch('/:id', handle(async (req) => {
  const body = req.body || {};
  if (body.notify !== undefined && typeof body.notify !== 'boolean') throw new CatalogError('Notify must be on or off.');
  const { order, notifiable } = changeOrder(orderId(req), {
    status: body.status === undefined ? undefined : String(body.status),
    courier: body.courier,
    tracking: body.tracking
  });
  const tell = body.notify === undefined ? getOrderSettings().notifyCustomer : body.notify;
  const customer = tell && notifiable ? await notifyCustomer(order.id) : { state: 'off' };
  return { order, customer };
}));
router.post('/:id/sheet', handle(async (req) => ({ order: await addOrderToSheet(orderId(req)) })));

export default router;
