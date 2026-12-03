// The business's Google Sheet: reading its product rows and, when allowed,
// adding orders to an "Orders" tab. Only the spreadsheet the owner pasted is
// ever opened. Tokens come from the master DB (SaaS mode).
import { getSheetsConnection, updateSheetsAccess } from '../master.js';
import { googleConfig, sheetsApi, refreshAccessToken, GoogleError, SHEETS_WRITE_SCOPE } from '../google.js';
import { encryptSecret, decryptSecret } from '../secrets.js';
import { CatalogError, MAX_PRODUCTS } from '../sheetParse.js';

export const ORDERS_TAB = 'Orders';
export const ORDER_HEADER = ['Order', 'Date', 'Channel', 'Name', 'Phone', 'Address', 'Items', 'Total', 'Other details'];

// From a pasted link, or the bare id.
export function parseSpreadsheetId(input) {
  const text = String(input || '').trim();
  const fromUrl = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(text)?.[1];
  return fromUrl || (/^[A-Za-z0-9_-]{25,}$/.test(text) ? text : null);
}

const quoted = (tab) => `'${String(tab).replace(/'/g, "''")}'`;

export function createSheetsService({ userId, env = process.env, now = () => new Date() }) {
  const connection = () => (userId ? getSheetsConnection(userId) : null);
  const connected = () => Boolean(googleConfig(env).enabled && connection());
  const canWrite = () => Boolean(connected() && String(connection().scope).split(/\s+/).includes(SHEETS_WRITE_SCOPE));

  async function accessToken(force = false) {
    const c = connection();
    if (!c) throw new CatalogError('Google Sheets is not connected.', 409);
    const current = decryptSecret(c.access_token, env);
    if (!force && current && c.expires_at > now().getTime() + 60_000) return current;
    const refresh = decryptSecret(c.refresh_token, env);
    if (!refresh) throw new CatalogError('Please connect Google Sheets again.', 409);
    const cfg = googleConfig(env);
    try {
      const tokens = await refreshAccessToken({ clientId: cfg.clientId, clientSecret: cfg.clientSecret, refreshToken: refresh });
      updateSheetsAccess(userId, {
        accessToken: encryptSecret(tokens.access_token, env),
        expiresAt: now().getTime() + (Number(tokens.expires_in) || 3600) * 1000
      });
      return tokens.access_token;
    } catch (err) {
      if (err.code === 'invalid_grant') throw new CatalogError('Google Sheets access expired. Please connect it again.', 409);
      throw new CatalogError('Could not reach Google Sheets.', 502);
    }
  }

  async function call(method, path, options) {
    try {
      try {
        return await sheetsApi(await accessToken(), method, path, options);
      } catch (err) {
        if (!(err instanceof GoogleError) || err.status !== 401) throw err;
        return await sheetsApi(await accessToken(true), method, path, options);
      }
    } catch (err) {
      if (err instanceof CatalogError) throw err;
      if (err.status === 403) throw new CatalogError('The connected Google account cannot open this sheet.', 403);
      if (err.status === 404) throw new CatalogError('Sheet not found. Check the link.', 404);
      throw new CatalogError('Could not reach Google Sheets.', 502);
    }
  }

  async function info(spreadsheetId) {
    const data = await call('GET', `/${encodeURIComponent(spreadsheetId)}`, { query: { fields: 'properties.title,sheets.properties.title' } });
    return {
      title: String(data.properties?.title || '').slice(0, 150),
      tabs: (data.sheets || []).map((s) => String(s.properties?.title || '')).filter(Boolean)
    };
  }

  async function rows(spreadsheetId, tab) {
    const range = encodeURIComponent(`${quoted(tab)}!A1:AN${MAX_PRODUCTS + 20}`);
    const data = await call('GET', `/${encodeURIComponent(spreadsheetId)}/values/${range}`);
    return (data.values || []).map((r) => r.map((v) => String(v ?? '')));
  }

  async function appendOrder(spreadsheetId, row) {
    if (!canWrite()) throw new CatalogError('Allow Sheuli to write to your sheet first.', 409);
    const id = encodeURIComponent(spreadsheetId);
    const { tabs } = await info(spreadsheetId);
    const values = [row];
    if (!tabs.includes(ORDERS_TAB)) {
      await call('POST', `/${id}:batchUpdate`, { body: { requests: [{ addSheet: { properties: { title: ORDERS_TAB } } }] } });
      values.unshift(ORDER_HEADER);
    }
    // RAW: a customer's text is never run as a formula.
    await call('POST', `/${id}/values/${encodeURIComponent(`${quoted(ORDERS_TAB)}!A1`)}:append`, {
      query: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
      body: { values }
    });
  }

  return { connection, connected, canWrite, info, rows, appendOrder };
}
