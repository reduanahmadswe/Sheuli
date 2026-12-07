import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import cookie from 'cookie';
import { Server } from 'socket.io';

import config from './config.js';
import { mountFrontend } from './frontend.js';
import logger from './logger.js';
import { requireAuth, COOKIE_NAME, hasInternalAuth } from './middleware/auth.js';
import { initWhatsApp, getConnectionStatus, getLastQr, destroyClient, getClientInfo, getConnectionDetails } from './whatsapp.js';
import { getAllSettings, closeDb } from './db.js';
import { getScheduleStatus } from './schedule.js';
import { startBackgroundJobs } from './jobs.js';
import { setSocketIo } from './summary.js';

import authRoutes from './routes/auth.js';
import settingsRoutes from './routes/settings.js';
import scheduleRoutes from './routes/schedule.js';
import contactsRoutes from './routes/contacts.js';
import logsRoutes from './routes/logs.js';
import statusRoutes from './routes/status.js';
import chatsRoutes from './routes/chats.js';
import summariesRoutes from './routes/summaries.js';
import diagnosticsRoutes from './routes/diagnostics.js';
import whatsappRoutes from './routes/whatsapp.js';
import draftsRoutes from './routes/drafts.js';
import remindersRoutes from './routes/reminders.js';
import testChatRoutes from './routes/testChat.js';
import insightsRoutes from './routes/insights.js';
import pushRoutes from './routes/push.js';
import calendarRoutes from './routes/calendar.js';
import telegramRoutes from './routes/telegram.js';
import metaInternalRoutes from './routes/metaInternal.js';
import catalogRoutes from './routes/catalog.js';
import ordersRoutes from './routes/orders.js';
import emailRoutes from './routes/email.js';
import broadcastRoutes from './routes/broadcasts.js';
import followUpRoutes from './routes/followUps.js';
import commentRoutes from './routes/comments.js';
import handoffRoutes from './routes/handoff.js';
import widgetRoutes from './routes/widget.js';
import knowledgeRoutes from './routes/knowledge.js';
import invoiceRoutes from './routes/invoices.js';
import widgetPublicRoutes from './routes/widgetPublic.js';
import { setBroadcastIo, runBroadcasts } from './broadcast.js';
import { startTelegram, shutdownTelegram } from './telegram/service.js';
import './platforms/widget.js';

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.logsDir, { recursive: true });
fs.mkdirSync(config.backup.dir, { recursive: true });

// One-time migration: earlier versions kept the WhatsApp session under
// <root>/data/wwebjs_auth. It now lives at STORAGE_DIR/.wwebjs_auth (see
// config.js) so it sits alongside the DB/backups/logs under one persistent
// root. Move an existing session over so an already-linked account survives
// this upgrade without a re-scan.
const legacySessionDir = path.join(config.dataDir, 'wwebjs_auth');
if (!fs.existsSync(config.sessionAuthDir) && fs.existsSync(legacySessionDir)) {
  fs.mkdirSync(path.dirname(config.sessionAuthDir), { recursive: true });
  fs.renameSync(legacySessionDir, config.sessionAuthDir);
  logger.info(
    { from: legacySessionDir, to: config.sessionAuthDir },
    'Migrated WhatsApp session folder to its new STORAGE_DIR location'
  );
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true }
});

app.set('io', io);
app.set('trust proxy', 1);

app.use(cors({ origin: true, credentials: true }));
app.use('/widget', express.static(path.join(config.rootDir, 'backend', 'public', 'widget')));
app.use('/widget', widgetPublicRoutes);
app.use(express.json());
app.use(cookieParser(config.sessionSecret));

setSocketIo(io);

// Intentionally unauthenticated — Railway (and any other platform) healthcheck
// hits this directly with no session cookie.
app.get('/health', (req, res) => {
  const status = getConnectionStatus();
  res.json({
    status: 'ok',
    whatsapp: status === 'connected' || status === 'ready' ? 'connected' : 'disconnected',
    uptime: process.uptime()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/settings/schedule', requireAuth, scheduleRoutes);
app.use('/api/settings', requireAuth, settingsRoutes);
app.use('/api/contacts', requireAuth, contactsRoutes);
app.use('/api/logs', requireAuth, logsRoutes);
app.use('/api/status', requireAuth, statusRoutes);
app.use('/api/chats', requireAuth, chatsRoutes);
app.use('/api/summaries', requireAuth, summariesRoutes);
app.use('/api/diagnostics', requireAuth, diagnosticsRoutes);
app.use('/api/whatsapp', requireAuth, whatsappRoutes);
app.use('/api/drafts', requireAuth, draftsRoutes);
app.use('/api/reminders', requireAuth, remindersRoutes);
app.use('/api/test-chat', requireAuth, testChatRoutes);
app.use('/api/insights', requireAuth, insightsRoutes);
app.use('/api/push', requireAuth, pushRoutes);
app.use('/api/calendar', requireAuth, calendarRoutes);
app.use('/api/telegram', requireAuth, telegramRoutes);
app.use('/api/meta-internal', requireAuth, metaInternalRoutes);
app.use('/api/catalog', requireAuth, catalogRoutes);
app.use('/api/orders', requireAuth, ordersRoutes);
app.use('/api/email', requireAuth, emailRoutes);
app.use('/api/broadcasts', requireAuth, broadcastRoutes);
app.use('/api/follow-ups', requireAuth, followUpRoutes);
app.use('/api/comments', requireAuth, commentRoutes);
app.use('/api/handoff', requireAuth, handoffRoutes);
app.use('/api/widget', requireAuth, widgetRoutes);
app.use('/api/knowledge', requireAuth, knowledgeRoutes);
app.use('/api/invoices', requireAuth, invoiceRoutes);

mountFrontend(app, config.rootDir);

app.use((err, req, res, next) => {
  logger.error({ err: err.message }, 'Unhandled Express error');
  res.status(500).json({ error: 'Internal server error' });
});

io.use((socket, next) => {
  try {
    if (config.tenantMode) {
      return hasInternalAuth(socket.request.headers) ? next() : next(new Error('unauthorized'));
    }
    const rawCookieHeader = socket.request.headers.cookie;
    if (!rawCookieHeader) return next(new Error('unauthorized'));
    const parsed = cookie.parse(rawCookieHeader);
    const rawValue = parsed[COOKIE_NAME];
    if (!rawValue) return next(new Error('unauthorized'));
    const unsigned = cookieParser.signedCookie(rawValue, config.sessionSecret);
    if (unsigned !== 'authenticated') return next(new Error('unauthorized'));
    return next();
  } catch (err) {
    return next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  logger.debug({ id: socket.id }, 'Dashboard client connected via WebSocket');
  socket.emit('whatsapp:status', getConnectionDetails());
  const qr = getLastQr();
  if (qr) socket.emit('whatsapp:qr', { qr });
  socket.emit('schedule:status', getScheduleStatus(getAllSettings()));
});

// Purely a display convenience for the dashboard (countdown / "next wake" text) —
// actual enforcement always re-evaluates isAssistantActive() live on each incoming
// message in whatsapp.js, so this timer can never cause a missed cutoff.
setInterval(() => {
  io.emit('schedule:status', getScheduleStatus(getAllSettings()));
}, 30000).unref();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    logger.error(`Port ${config.port} is already in use by another instance of Sheuli (or another process). Please close the running instance before starting a new one.`);
    process.exit(1);
  } else {
    logger.error({ err: err.message, code: err.code }, 'Server listen error');
  }
});

// Bind 0.0.0.0, not just localhost — required inside containers (Railway,
// Docker generally) where the platform's proxy connects from outside the
// container's loopback interface.
// In SaaS mode each user's bot is private to the container: only the
// gateway on the same machine may reach it.
const listenHost = config.tenantMode ? '127.0.0.1' : '0.0.0.0';
server.listen(config.port, listenHost, () => {
  logger.info(`Sheuli ${config.tenantMode ? `bot for user ${config.tenantId}` : 'dashboard + API'} listening on ${listenHost}:${config.port}`);
  setSocketIo(io);
  startBackgroundJobs();
  // Independent of WhatsApp: neither waits for, or can stop, the other.
  startTelegram(io);
  // Carries on with a broadcast that was going out before a restart.
  setBroadcastIo(io);
  runBroadcasts();
  initWhatsApp(io).catch((err) => {
    logger.error({ err: err.message }, 'Failed to initialize WhatsApp client');
  });
});

process.on('unhandledRejection', (reason) => {
  if (reason && typeof reason === 'object' && Object.keys(reason).length === 0) {
    return;
  }
  const message = reason instanceof Error ? reason.message : String(reason);
  logger.error({ reason: message }, 'Unhandled promise rejection — exiting (PM2 will restart)');
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.error({ err: err.message, stack: err.stack }, 'Uncaught exception — exiting (PM2 will restart)');
  process.exit(1);
});

async function gracefulShutdown(signal) {
  // Railway sends SIGTERM on every redeploy/restart — close the WhatsApp
  // client and the DB cleanly so nothing is left mid-write.
  logger.info(`Received ${signal} — shutting down Sheuli gracefully...`);
  await Promise.all([shutdownTelegram(), destroyClient()]);
  try {
    closeDb();
  } catch (err) {
    logger.warn({ err: err?.message || err }, 'Error closing database (continuing shutdown)');
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
