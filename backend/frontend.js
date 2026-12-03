// Where the web pages come from.
//
// In production (NODE_ENV=production, as the Docker image sets) the backend
// serves the built frontend from frontend/dist, so the whole app is one port.
// In development the Vite dev server on FRONTEND_URL (default
// http://localhost:5173) is the only frontend: the backend serves the API
// alone and sends page requests there, so an old dist build is never shown.

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const isApiPath = (p) => p.startsWith('/api') || p.startsWith('/socket.io');

export function mountFrontend(app, rootDir, env = process.env) {
  if (env.NODE_ENV === 'production') {
    const dist = path.join(rootDir, 'frontend', 'dist');
    if (!fs.existsSync(dist)) return;
    app.use(express.static(dist));
    app.get('*', (req, res, next) => {
      if (isApiPath(req.path)) return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
    return;
  }

  const frontendUrl = String(env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  app.get('*', (req, res, next) => {
    if (isApiPath(req.path)) return next();
    res.redirect(302, frontendUrl + req.originalUrl);
  });
}
