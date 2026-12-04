// Encryption at rest for tokens Sheuli keeps for a user (Google refresh tokens,
// later Telegram bot tokens). AES-256-GCM; the key comes from
// TOKEN_ENCRYPTION_KEY (64 hex chars) or, if that is not set, is derived from
// SESSION_SECRET. The gateway and every bot process read the same env, so both
// derive the same key. Changing the key makes stored tokens unreadable, and
// users then simply connect again.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PREFIX = 'enc1';

// Values that were once used when SESSION_SECRET was missing. They are public
// (they are in this file), so they must never sign a cookie.
export const KNOWN_WEAK_SECRETS = new Set([
  'sheuli-dev-secret-change-me',
  'ai-helper-dev-secret-change-me',
  'change-this-to-a-long-random-string'
]);
const LEGACY_DEFAULT = 'sheuli-dev-secret-change-me';

export function isStrongSecret(value) {
  const s = String(value || '');
  return s.length >= 32 && !KNOWN_WEAK_SECRETS.has(s);
}

// The secret that signs login cookies. A missing, short or published value is
// never used: a random one is made once and kept in the master folder, so a
// server whose .env lacks SESSION_SECRET is still safe and keeps its logins
// across restarts. The original (weak) value is remembered in
// SESSION_SECRET_PREVIOUS only so tokens encrypted with it can still be read.
export function resolveSessionSecret({ env = process.env, dir, log = console } = {}) {
  const given = String(env.SESSION_SECRET || '');
  if (isStrongSecret(given)) return given;

  const file = path.join(dir, 'session-secret');
  let secret = '';
  try {
    secret = fs.readFileSync(file, 'utf8').trim();
  } catch {
    secret = '';
  }
  if (!isStrongSecret(secret)) {
    secret = crypto.randomBytes(48).toString('hex');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, secret, { mode: 0o600 });
  }
  log.warn?.(
    given
      ? 'SESSION_SECRET is too short or is a published example; using a generated secret instead (set a strong one in .env)'
      : 'SESSION_SECRET is not set; using a generated secret kept on disk (set one in .env)'
  );
  env.SESSION_SECRET_PREVIOUS = given || LEGACY_DEFAULT;
  env.SESSION_SECRET = secret;
  return secret;
}

const derive = (base) => crypto.createHash('sha256').update(`sheuli-token-key:${base}`).digest();

function keyFrom(env = process.env) {
  const hex = String(env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(hex)) return Buffer.from(hex, 'hex');
  return derive(env.SESSION_SECRET || LEGACY_DEFAULT);
}

// Keys that may have encrypted older tokens: the current one first.
function readKeys(env = process.env) {
  const keys = [keyFrom(env)];
  for (const base of [env.SESSION_SECRET_PREVIOUS, env.SESSION_SECRET, LEGACY_DEFAULT]) {
    if (base) keys.push(derive(base));
  }
  const seen = new Set();
  return keys.filter((k) => {
    const id = k.toString('hex');
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function encryptSecret(plain, env) {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(env), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
}

// Returns null for anything it cannot open (wrong key, tampered, empty).
export function decryptSecret(stored, env) {
  if (!stored) return null;
  const [prefix, iv, tag, data] = String(stored).split(':');
  if (prefix !== PREFIX || !iv || !tag || !data) return null;
  for (const key of readKeys(env)) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      // try the next key
    }
  }
  return null;
}

// For logs and API responses: never the secret itself.
export function maskSecret(value) {
  const s = String(value || '');
  if (s.length <= 8) return s ? '••••' : '';
  return `${s.slice(0, 4)}••••${s.slice(-2)}`;
}
