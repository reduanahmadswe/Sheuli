import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODEL } from './models.js';
import { resolveSessionSecret } from './secrets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(rootDir, '.env') });

function required(name, value) {
  if (!value) {
    // eslint-disable-next-line no-console
    console.warn(`[Sheuli] Warning: environment variable ${name} is not set.`);
  }
  return value;
}

// All PERSISTENT state (SQLite DB, WhatsApp session, backups, file logs) lives
// under STORAGE_DIR. Locally this defaults to the project root, so local dev
// needs zero extra setup and behaves exactly as before. On Railway, set
// STORAGE_DIR to the path where a persistent Volume is mounted (e.g.
// /app/storage) — everything outside a Volume is wiped on every deploy/restart,
// so this is what survives redeploys.
const storageDir = path.resolve(rootDir, process.env.STORAGE_DIR || './');

export const config = {
  rootDir,
  storageDir,
  dataDir: path.join(storageDir, 'data'),
  logsDir: path.join(storageDir, 'logs'),
  dbPath: path.join(storageDir, 'data', 'sheuli.db'),
  sessionAuthDir: path.join(storageDir, '.wwebjs_auth'),

  // FIX 2 (v12): only pin a specific WhatsApp Web version if WA_WEB_VERSION is
  // explicitly set. A hardcoded fallback here previously went stale — WhatsApp
  // stopped accepting that version, so pairing would succeed and then the
  // server would immediately unpair us (reason: LOGOUT). Leaving this unset
  // lets whatsapp-web.js fall through to its own default behavior, which
  // serves the live/current WhatsApp Web page instead of a frozen one. Only
  // set WA_WEB_VERSION again if a future WhatsApp update breaks compatibility
  // and a specific known-good version (see
  // https://github.com/wppconnect-team/wa-version/tree/main/html) is needed
  // as a stopgap.
  pinnedWebVersion: process.env.WA_WEB_VERSION || null,

  port: Number(process.env.PORT) || 5000,
  timezone: process.env.TIMEZONE || 'Asia/Dhaka',

  openaiApiKey: required('OPENAI_API_KEY', process.env.OPENAI_API_KEY),
  // Single-user mode only; in SaaS mode the gateway handles accounts.
  dashboardPassword: process.env.TENANT_MODE === '1' ? '' : required('DASHBOARD_PASSWORD', process.env.DASHBOARD_PASSWORD),

  // SaaS: each user's bot runs as its own process started by gateway.js.
  tenantMode: process.env.TENANT_MODE === '1',
  tenantId: Number(process.env.TENANT_ID) || null,
  internalSecret: process.env.INTERNAL_SECRET || '',
  masterDbPath: process.env.MASTER_DB_PATH || '',
  // Never a published default (secrets.js). In SaaS mode the gateway has
  // already resolved it and passes it on.
  sessionSecret: resolveSessionSecret({
    env: process.env,
    dir: path.join(storageDir, 'data'),
    log: { warn: (msg) => console.warn(`[Sheuli] ${msg}`) } // eslint-disable-line no-console
  }),

  isProduction: process.env.NODE_ENV === 'production',


  // FEATURE 3: automatic SQLite backups.
  backup: {
    dir: path.join(storageDir, 'backups'),
    time: process.env.BACKUP_TIME && /^\d{2}:\d{2}$/.test(process.env.BACKUP_TIME) ? process.env.BACKUP_TIME : '03:00',
    keep: 7
  },

  defaults: {
    model: DEFAULT_MODEL, // allowed models and their prices: models.js
    maxTokens: 150,
    temperature: 0.7,
    rateLimitPerHour: 10, // 0 = unlimited (rate limiting off) — see routes/settings.js validation
    whatsappGroupsEnabled: false,
    ownerPauseMinutes: 30, // stay quiet in a chat after the owner replies; 0 = never pause
    memoryLength: 10,
    autoReplyEnabled: false,
    mode: 'manual', // 'manual' | 'schedule'
    scheduleStart: '23:00',
    scheduleEnd: '07:30',
    scheduleDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    costLimitDaily: 0.5,
    dailySummaryEnabled: true,
    dailySummaryTime: '08:00',
    dailySummarySkipIfEmpty: false,
    assistantName: 'Sheuli',
    religion: 'islam', // 'islam' | 'hindu' | 'christian' | 'buddhist' | 'other'
    customRules: [], // [{ trigger, reply }] the owner's own answers
    customInstructions: '',
    emojiEnabled: true,
    styleSamples: [], // the owner's own messages, to copy their way of writing
    quietEndings: true, // react to "ok" / "thanks" / "bye" instead of replying
    memoryEnabled: false, // note things about contacts (a paid AI call)
    draftMode: false, // write replies but send only after the owner approves
    remindersEnabled: false, // make reminders from times mentioned in messages
    knowledge: '', // facts the owner wants shared: prices, address, FAQ
    modePriority: ['manual', 'calendar', 'schedule'], // see availability.js
    scheduleModeId: '', // mode used inside the reply timetable; '' = none
    calendarPrivacy: 'private', // 'private' | 'busy' | 'public'
    calendarShareTitle: false, // only with 'public'
    calendarShareLocation: false,
    telegramWelcomeEnabled: true, // answer /start with a welcome message
    telegramWelcome: '', // '' = the built-in greeting
    telegramWhitelistOnly: false, // answer only Telegram contacts the owner allowed
    ownerChatEnabled: true, // plain-words chat with the assistant in the owner's own chat (ownerAssistant.js)
    askOwnerEnabled: true, // tell the owner when the AI cannot answer (handoff.js)
    broadcastDailyLimit: 150, // broadcast messages per day, to keep the number safe
    broadcastFooter: 'আর এমন মেসেজ না চাইলে STOP লিখুন।'
  }
};

export default config;
