// Encryption at rest for tokens Sheuli keeps for a user (Google refresh tokens,
// later Telegram bot tokens). AES-256-GCM; the key comes from
// TOKEN_ENCRYPTION_KEY (64 hex chars) or, if that is not set, is derived from
// SESSION_SECRET. The gateway and every bot process read the same env, so both
// derive the same key. Changing the key makes stored tokens unreadable, and
// users then simply connect again.
import crypto from 'node:crypto';

const PREFIX = 'enc1';

function keyFrom(env = process.env) {
  const hex = String(env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(hex)) return Buffer.from(hex, 'hex');
  const base = env.SESSION_SECRET || 'sheuli-dev-secret-change-me';
  return crypto.createHash('sha256').update(`sheuli-token-key:${base}`).digest();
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
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(env), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// For logs and API responses: never the secret itself.
export function maskSecret(value) {
  const s = String(value || '');
  if (s.length <= 8) return s ? '••••' : '';
  return `${s.slice(0, 4)}••••${s.slice(-2)}`;
}
