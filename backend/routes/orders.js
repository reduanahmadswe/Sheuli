// The Orders page (business accounts) and what the assistant collects.
import { Router } from 'express';
import { listOrders, countOrders, setOrderStatus, addOrderToSheet, getOrderSettings, saveOrderSettings } from '../orders.js';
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

router.patch('/:id', handle((req) => ({ order: setOrderStatus(orderId(req), String(req.body?.status || '')) })));
router.post('/:id/sheet', handle(async (req) => ({ order: await addOrderToSheet(orderId(req)) })));

export default router;
