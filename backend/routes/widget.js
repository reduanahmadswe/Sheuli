import { Router } from 'express';
import crypto from 'node:crypto';
import { getWidgetConfig, saveWidgetConfig, deleteWidgetConfig, getAllSettings } from '../db.js';
import { handle } from './shared.js';

const router = Router();

router.get('/', handle(() => {
  const cfg = getWidgetConfig();
  if (!cfg) return { connected: false };
  const settings = getAllSettings();
  return {
    connected: true,
    widgetId: cfg.widget_id,
    name: cfg.name,
    domains: cfg.domains,
    color: cfg.color,
    greeting: cfg.greeting,
    enabled: Boolean(cfg.enabled),
    assistantName: settings.assistantName
  };
}));

router.post('/connect', handle((req) => {
  const { name, domains } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return { __status: 400, error: 'Website name is required.' };
  }
  if (!domains || typeof domains !== 'string' || !domains.trim()) {
    return { __status: 400, error: 'At least one domain is required.' };
  }
  const cleanDomains = domains
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
    .filter(Boolean)
    .join(', ');
  if (!cleanDomains) return { __status: 400, error: 'Enter a valid domain.' };

  const existing = getWidgetConfig();
  const widgetId = existing?.widget_id || crypto.randomBytes(16).toString('hex');
  saveWidgetConfig({
    widgetId,
    name: name.trim().slice(0, 80),
    domains: cleanDomains,
    color: req.body.color || '#6366f1',
    greeting: String(req.body.greeting || '').trim().slice(0, 300),
    enabled: true
  });
  const cfg = getWidgetConfig();
  const settings = getAllSettings();
  return {
    connected: true,
    widgetId: cfg.widget_id,
    name: cfg.name,
    domains: cfg.domains,
    color: cfg.color,
    greeting: cfg.greeting,
    enabled: Boolean(cfg.enabled),
    assistantName: settings.assistantName,
    script: embedScript(req, cfg.widget_id)
  };
}));

router.put('/', handle((req) => {
  const cfg = getWidgetConfig();
  if (!cfg) return { __status: 404, error: 'Widget is not connected.' };
  const updates = {};
  if (req.body.name != null) updates.name = String(req.body.name).trim().slice(0, 80);
  if (req.body.domains != null) {
    updates.domains = String(req.body.domains)
      .split(',')
      .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
      .filter(Boolean)
      .join(', ');
  }
  if (req.body.color != null) updates.color = String(req.body.color).trim().slice(0, 20);
  if (req.body.greeting != null) updates.greeting = String(req.body.greeting).trim().slice(0, 300);
  if (req.body.enabled != null) updates.enabled = Boolean(req.body.enabled);
  saveWidgetConfig({ ...cfg, widget_id: cfg.widget_id, ...updates });
  const updated = getWidgetConfig();
  const settings = getAllSettings();
  return {
    connected: true,
    widgetId: updated.widget_id,
    name: updated.name,
    domains: updated.domains,
    color: updated.color,
    greeting: updated.greeting,
    enabled: Boolean(updated.enabled),
    assistantName: settings.assistantName,
    script: embedScript(req, updated.widget_id)
  };
}));

router.delete('/', handle(() => {
  deleteWidgetConfig();
  return { connected: false };
}));

function embedScript(req, widgetId) {
  const proto = req.secure || req.headers['x-forwarded-proto']?.split(',')[0]?.trim() === 'https' ? 'https' : 'http';
  const host = req.get('host');
  return `<script src="${proto}://${host}/widget/loader.js" data-widget-id="${widgetId}" async></script>`;
}

export default router;
