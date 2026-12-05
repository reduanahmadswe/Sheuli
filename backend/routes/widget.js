// The owner's side of the website widget: connect, change, remove.
import crypto from 'node:crypto';
import { Router } from 'express';
import config from '../config.js';
import { getWidgetConfig, saveWidgetConfig, deleteWidgetConfig } from '../db.js';
import { CatalogError } from '../sheetParse.js';
import { handle } from './shared.js';

const router = Router();

const cleanDomains = (value) =>
  String(value ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter((d) => d === '*' || /^[a-z0-9.-]+(:\d+)?$/.test(d))
    .slice(0, 20)
    .join(', ');

// In the multi-user setup the id carries the user, so the gateway can route it.
export function newWidgetId(tenant = config.tenantMode ? config.tenantId : null) {
  return tenant ? `u${tenant}-${crypto.randomBytes(12).toString('hex')}` : crypto.randomBytes(16).toString('hex');
}

const usable = (id) => Boolean(id) && (!config.tenantMode || id.startsWith(`u${config.tenantId}-`));

function view() {
  const cfg = getWidgetConfig();
  if (!cfg) return { connected: false };
  return { connected: true, widgetId: cfg.widget_id, name: cfg.name, domains: cfg.domains };
}

router.get('/', handle(() => view()));

router.post('/connect', handle((req) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  if (!name) throw new CatalogError('Website name is required.');
  const domains = cleanDomains(req.body?.domains);
  if (!domains) throw new CatalogError('Enter a valid domain.');
  const existing = getWidgetConfig();
  if (existing && !usable(existing.widget_id)) deleteWidgetConfig();
  saveWidgetConfig({ widgetId: usable(existing?.widget_id) ? existing.widget_id : newWidgetId(), name, domains, enabled: true });
  return view();
}));

router.delete('/', handle(() => {
  deleteWidgetConfig();
  return view();
}));

export default router;
