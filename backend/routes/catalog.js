// The Products page (business accounts). Connecting and disconnecting Google
// happens in the gateway.
import express, { Router } from 'express';
import { createThrottle } from '../conversation.js';
import { listCatalog, getSource, importFile, importImage, chooseSheet, syncSheet, clearCatalog, sheetsService, SYNC_EVERY_MS } from '../catalog.js';
import { CatalogError, MAX_IMAGE_BYTES, imageType } from '../sheetParse.js';
import { saveProduct, deleteProduct, saveImage, imagePath } from '../productStore.js';
import { suggestTags } from '../tagWriter.js';
import { businessOnly, handle } from './shared.js';

const router = Router();
const allow = createThrottle(3000);
router.use(businessOnly);

function status() {
  const sheets = sheetsService();
  const connection = sheets.connection();
  return {
    google: { connected: sheets.connected(), canWrite: sheets.canWrite(), email: connection?.google_email || null },
    source: getSource(),
    syncMinutes: SYNC_EVERY_MS / 60000,
    products: listCatalog()
  };
}

const slow = (task) =>
  handle(async (req) => {
    if (!allow(req.path)) throw new CatalogError('Wait a moment before the next try.', 429);
    return task(req);
  });

router.get('/', handle(() => status()));

// The file itself is the request body; its name comes in the query.
// Files are checked again by size per kind (1 MB sheets, 4 MB photos).
const rawFile = express.raw({ type: 'application/octet-stream', limit: MAX_IMAGE_BYTES });
const readRaw = (req, res, next) => rawFile(req, res, (err) => (err ? res.status(err.status || 400).json({ error: err.status === 413 ? 'The file is too large.' : 'Could not read the upload.' }) : next()));

// Products added by hand.
const productId = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw new CatalogError('Product not found.', 404);
  return id;
};
router.post('/products', handle((req) => {
  saveProduct(req.body || {});
  return status();
}));
router.put('/products/:id', handle((req) => {
  saveProduct(req.body || {}, productId(req));
  return status();
}));
router.delete('/products/:id', handle((req) => {
  deleteProduct(productId(req));
  return status();
}));
const allowTags = createThrottle(3000);
router.post('/tags', handle(async (req) => {
  if (!allowTags('tags')) throw new CatalogError('Wait a moment before the next try.', 429);
  return { tags: await suggestTags(req.body) };
}));
router.post('/images', readRaw, handle((req) => ({ name: saveImage(req.body) })));
router.get('/images/:name', (req, res) => {
  try {
    res.sendFile(imagePath(req.params.name), { dotfiles: 'allow' });
  } catch {
    res.status(404).json({ error: 'Photo not found.' });
  }
});

router.post(
  '/upload',
  readRaw,
  handle(async (req) => {
    if (!Buffer.isBuffer(req.body)) throw new CatalogError('Upload an .xlsx or .csv file.');
    const name = String(req.query.name || '');
    if (imageType(req.body)) {
      if (!allow('/upload-image')) throw new CatalogError('Wait a moment before the next try.', 429);
      const imported = await importImage(req.body, name);
      return { ...status(), imported };
    }
    const imported = importFile(req.body, name);
    return { ...status(), imported };
  })
);

router.post('/sheet', slow(async (req) => {
  const result = await chooseSheet({ link: req.body?.link, tab: String(req.body?.tab || '') });
  return { ...status(), imported: result };
}));

router.post('/sync', slow(async () => {
  const result = await syncSheet();
  return { ...status(), imported: result };
}));

router.delete('/', handle(() => {
  clearCatalog();
  return status();
}));

export default router;
