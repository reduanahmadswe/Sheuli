// The website chat widget in the multi-user setup. Visitors have no login, so
// these paths are open: the widget id says whose bot answers (u<userId>-<hex>).
// Nothing that grants dashboard access is ever forwarded.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLimiter } from './security.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public', 'widget');
const ROUTE = /^\/(?:config|message|history|media)\/u(\d{1,9})-[a-f0-9]{24}(?:\/[a-zA-Z0-9_-]{8,40}){0,1}(?:\/[a-f0-9]{32}\.(?:jpg|png|webp|ogg|mp3|m4a))?$/;

export function mountWidget(app, { botFor, proxy }) {
  const tooMany = createLimiter(120, 60_000);
  app.use('/widget', express.static(PUBLIC_DIR));
  app.use('/widget', (req, res) => {
    const match = ROUTE.exec(req.path);
    if (!match) return res.status(404).json({ error: 'Not found' });
    if (tooMany(req.ip)) return res.status(429).json({ error: 'Too many requests.' });
    const bot = botFor(Number(match[1]));
    if (!bot?.proc || !bot.ready) return res.status(503).json({ error: 'Chat is not available right now.' });
    delete req.headers.cookie;
    delete req.headers.authorization;
    delete req.headers['x-internal-auth'];
    delete req.headers['x-forwarded-host'];
    req.url = req.originalUrl;
    return proxy.web(req, res, { target: `http://127.0.0.1:${bot.port}` });
  });
}
