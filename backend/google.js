// Google OAuth 2.0 and Calendar API over plain fetch (no SDK). Used by the
// gateway (sign in, linking, connecting Calendar) and by each bot process
// (reading and writing calendar events). `fetchImpl` can be swapped in tests.
import crypto from 'node:crypto';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export const LOGIN_SCOPES = ['openid', 'email', 'profile'];
// Least needed: read/write events, and list calendars so the owner can choose
// which ones count. Not the full `calendar` scope.
export const CALENDAR_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
];

// Reading the one spreadsheet the business chose. Writing is asked for only if
// the owner turns on "add orders to my sheet". Both are "sensitive" scopes in
// Google's verification; neither gives access to the rest of Drive.
export const SHEETS_READ_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
export const SHEETS_WRITE_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const SHEETS_SCOPES = ['openid', 'email', SHEETS_READ_SCOPE];
export const SHEETS_ORDER_SCOPES = ['openid', 'email', SHEETS_WRITE_SCOPE];

// Reading new mail and sending replies, nothing else (no delete, no settings).
// gmail.readonly is a "restricted" scope: until Google has verified the app,
// only test users or a small number of people can allow it.
export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_SCOPES = ['openid', 'email', GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE];

export const CALLBACK_PATH = '/api/auth/google/callback';

let fetchImpl = (...args) => globalThis.fetch(...args);
export function setFetch(fn) {
  fetchImpl = fn || ((...args) => globalThis.fetch(...args));
}

export function googleConfig(env = process.env) {
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  return {
    enabled: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectBase: String(env.GOOGLE_REDIRECT_BASE || '').trim().replace(/\/+$/, '')
  };
}

export class GoogleError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function pkcePair() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export function randomState() {
  return b64url(crypto.randomBytes(24));
}

export function buildAuthUrl({ clientId, redirectUri, scopes, state, codeChallenge, offline = false, loginHint = '' }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });
  if (offline) {
    // A refresh token is only handed out with consent, so ask every time.
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
  } else {
    params.set('prompt', 'select_account');
  }
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params}`;
}

async function readJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

async function tokenRequest(form) {
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString()
  });
  const data = await readJson(res);
  if (!res.ok) throw new GoogleError(data.error_description || data.error || 'Google token request failed', { status: res.status, code: data.error || '' });
  return data;
}

export function exchangeCode({ clientId, clientSecret, code, verifier, redirectUri }) {
  return tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
}

export function refreshAccessToken({ clientId, clientSecret, refreshToken }) {
  return tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
}

// The access token came straight from Google's token endpoint over TLS, so
// what the userinfo endpoint says about it can be trusted.
export async function fetchUserInfo(accessToken) {
  const res = await fetchImpl(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = await readJson(res);
  if (!res.ok || !data.sub) throw new GoogleError('Could not read the Google profile', { status: res.status });
  return {
    id: String(data.sub),
    email: String(data.email || '').toLowerCase(),
    emailVerified: data.email_verified === true || data.email_verified === 'true',
    name: String(data.name || '').slice(0, 60),
    picture: /^https:\/\//.test(data.picture || '') ? String(data.picture).slice(0, 500) : null
  };
}

export async function revokeToken(token) {
  if (!token) return;
  try {
    await fetchImpl(`${REVOKE_URL}?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
  } catch {
    // Best effort: the stored copy is deleted either way.
  }
}

// One Google API call. Throws GoogleError (status 401 means the token is bad).
export const calendarApi = (accessToken, method, path, options) => apiCall('Calendar', CALENDAR_API, accessToken, method, path, options);
export const sheetsApi = (accessToken, method, path, options) => apiCall('Sheets', SHEETS_API, accessToken, method, path, { timeoutMs: 20000, ...options });

export const gmailApi = (accessToken, method, path, options) => apiCall('Gmail', GMAIL_API, accessToken, method, path, { timeoutMs: 20000, ...options });

async function apiCall(product, base, accessToken, method, path, { query, body, timeoutMs = 8000 } = {}) {
  const url = new URL(`${base}${path}`);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url.toString(), {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    if (res.status === 204) return {};
    const data = await readJson(res);
    if (!res.ok) throw new GoogleError(data.error?.message || `Google ${product} error ${res.status}`, { status: res.status });
    return data;
  } catch (err) {
    if (err instanceof GoogleError) throw err;
    throw new GoogleError(err.name === 'AbortError' ? `Google ${product} timed out` : err.message || `Google ${product} unreachable`);
  } finally {
    clearTimeout(timer);
  }
}
