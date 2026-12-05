// A business account's product list: from one Google Sheet or an uploaded file.
// The assistant answers price and stock questions from it.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LuCamera, LuPencil, LuPlus, LuRefreshCw, LuTrash2, LuUpload } from 'react-icons/lu';
import api from '../lib/api.js';
import GoogleButton from '../components/GoogleButton.jsx';
import { Card, Notice, errorText, taka } from '../components/ShopCard.jsx';
import ProductForm from '../components/ProductForm.jsx';
import { shrinkPhoto } from '../lib/photo.js';
import { googleError, googleUrl } from '../lib/google.js';
import { tr, dateLocale } from '../lib/i18n.js';

const MAX_FILE_BYTES = 1_000_000;
const SHOWN = 100;

function stock(p) {
  if (p.inStock === false) return <span className="text-red-600 dark:text-red-300">{tr('Out of stock')}</span>;
  if (p.quantity !== null) return p.quantity;
  if (p.inStock) return tr('In stock');
  return p.stockText || '—';
}

export default function Products() {
  const [params] = useSearchParams();
  const [info, setInfo] = useState(null);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [link, setLink] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  // null: closed; {}: a new product; a product: editing it.
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState(() => {
    if (params.get('error')) return { text: googleError(params.get('error')), error: true };
    if (params.get('google') === 'connected') return { text: tr('Google Sheets connected.') };
    return null;
  });

  const load = useCallback(async () => {
    const [catalog, account] = await Promise.all([api.get('/catalog'), api.get('/account').catch(() => ({ data: {} }))]);
    setInfo(catalog.data);
    setGoogleAvailable(Boolean(account.data.googleEnabled));
  }, []);

  useEffect(() => {
    load().catch((err) => setNotice({ text: errorText(err, tr('Could not load the products.')), error: true }));
  }, [load]);

  const run = async (request, done) => {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await request();
      if (data?.products) setInfo(data);
      else await load();
      const imported = data?.imported;
      setNotice({
        text: imported
          ? `${tr('{n} products imported.', { n: imported.count })}${imported.skipped ? ` ${tr('{n} rows skipped.', { n: imported.skipped })}` : ''}`
          : done
      });
      return true;
    } catch (err) {
      setNotice({ text: errorText(err), error: true });
      load().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  };

  const upload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const photo = file.type.startsWith('image/');
    if (!photo && file.size > MAX_FILE_BYTES) {
      setNotice({ text: tr('The file must be 1 MB or smaller.'), error: true });
      return;
    }
    if (info.products.some((p) => !p.manual) && !window.confirm(tr('Replace the imported products with this file? Products you added by hand stay.'))) return;
    run(async () => {
      if (photo) setNotice({ text: tr('Reading your photo. This takes about half a minute…') });
      const body = photo ? await shrinkPhoto(file) : file;
      return api.post('/catalog/upload', body, { params: { name: file.name }, headers: { 'Content-Type': 'application/octet-stream' }, timeout: 120000 });
    });
  };

  const saveProduct = async (form) => {
    const id = editing?.id;
    if (await run(() => (id ? api.put(`/catalog/products/${id}`, form) : api.post('/catalog/products', form)), tr('Saved'))) setEditing(null);
  };

  const choose = async (body) => {
    if (await run(() => api.post('/catalog/sheet', body))) setLink('');
  };

  if (!info) return notice ? <Notice notice={notice} /> : <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const { google, source, products } = info;
  const sheet = source?.type === 'sheet' ? source : null;
  const needle = search.trim().toLowerCase();
  const matches = needle ? products.filter((p) => `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(needle)) : products;
  const synced = source?.lastSyncAt ? new Date(source.lastSyncAt).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' }) : null;

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="page-title">{tr('Products')}</h1>
        <p className="page-lede">{tr('Your assistant answers price and stock questions from this list and never makes up a price.')}</p>
      </div>
      <Notice notice={notice} />

      {editing ? (
        <ProductForm
          key={editing.id || 'new'}
          product={editing.id ? editing : null}
          busy={busy}
          onSave={saveProduct}
          onCancel={() => setEditing(null)}
          onError={(text) => setNotice({ text, error: true })}
        />
      ) : (
        <button type="button" onClick={() => setEditing({})} className="btn-primary px-5">
          <LuPlus className="h-4 w-4" aria-hidden="true" />
          {tr('Add product')}
        </button>
      )}

      <Card
        title={tr('Google Sheets')}
        hint={google.connected ? google.email : tr('Sheuli reads only the sheet whose link you paste.')}
        action={
          sheet &&
          google.connected && (
            <button type="button" disabled={busy} onClick={() => run(() => api.post('/catalog/sync'))} className="btn-secondary px-3">
              <LuRefreshCw className="h-4 w-4" aria-hidden="true" />
              {tr('Sync now')}
            </button>
          )
        }
      >
        {sheet && (
          <div className="mb-4 space-y-2 text-sm">
            <a href={`https://docs.google.com/spreadsheets/d/${sheet.spreadsheetId}`} target="_blank" rel="noreferrer" className="font-semibold text-accent-strong underline">
              {sheet.title || tr('Open sheet')}
            </a>
            <p className="text-muted">
              {tr('Last synced')}: {synced} · {tr('Updates by itself every {n} minutes.', { n: info.syncMinutes })}
            </p>
            {sheet.error && <p className="text-red-700 dark:text-red-300">{tr(sheet.error)}</p>}
            {sheet.tabs?.length > 1 && (
              <label className="block max-w-xs">
                <span className="label">{tr('Tab with products')}</span>
                <select className="input" disabled={busy || !google.connected} value={sheet.tab} onChange={(e) => choose({ link: sheet.spreadsheetId, tab: e.target.value })}>
                  {sheet.tabs.filter((t) => t !== 'Orders').map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {google.connected ? (
          <div className="space-y-3">
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                choose({ link });
              }}
            >
              <input className="input" required value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" aria-label={tr('Google Sheet link')} />
              <button type="submit" disabled={busy} className="btn-primary px-4">{tr('Use this sheet')}</button>
            </form>
            <button
              type="button"
              disabled={busy}
              onClick={() => window.confirm(tr('Disconnect Google Sheets?')) && run(() => api.delete('/account/sheets'), tr('Disconnected'))}
              className="btn-secondary px-4"
            >
              {tr('Disconnect')}
            </button>
          </div>
        ) : googleAvailable ? (
          <GoogleButton href={googleUrl('sheets')} className="sm:!w-auto sm:px-6">{tr('Connect Google Sheets')}</GoogleButton>
        ) : (
          <p className="text-sm text-muted">{tr('Google Sheets is not set up on this server.')}</p>
        )}
      </Card>

      <Card title={tr('Upload Excel, CSV or a photo')} hint={tr('The first row names the columns: Name, Price, Stock, Description, SKU, Category. Bangla headers work too. Up to 1 MB.')}>
        <div className="flex flex-wrap gap-2">
          <label className={`btn-secondary cursor-pointer px-4 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            <LuUpload className="h-4 w-4" aria-hidden="true" />
            {tr('Choose file')}
            <input type="file" accept=".xlsx,.csv" className="sr-only" disabled={busy} onChange={upload} />
          </label>
          <label className={`btn-secondary cursor-pointer px-4 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            <LuCamera className="h-4 w-4" aria-hidden="true" />
            {tr('Photo of price list')}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={upload} />
          </label>
        </div>
        <p className="mt-3 text-sm text-muted">{tr('A clear photo or screenshot of a printed, handwritten or Excel price list works too. AI reads it into products; check the list below after it loads. Uses a few points.')}</p>
        {source?.type === 'file' && (
          <p className="mt-3 text-sm text-muted">
            {source.fileName} · {synced}
          </p>
        )}
      </Card>

      <Card
        title={`${tr('Product list')} (${products.length})`}
        action={
          products.length > 0 && (
            <button type="button" disabled={busy} onClick={() => window.confirm(tr('Remove all products?')) && run(() => api.delete('/catalog'), tr('Removed'))} className="btn-ghost px-3">
              {tr('Remove list')}
            </button>
          )
        }
      >
        {!products.length ? (
          <p className="text-sm text-muted">{tr('No products yet. Upload a file or link a Google Sheet above.')}</p>
        ) : (
          <>
            <input type="search" className="input sm:max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search products')} aria-label={tr('Search products')} />
            <div className="mt-3 overflow-x-auto">
              <table className="stack-table w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">{tr('Product')}</th>
                    <th className="py-2 pr-3 font-semibold">{tr('Price')}</th>
                    <th className="py-2 pr-3 font-semibold">{tr('Stock')}</th>
                    <th className="py-2 pr-3 font-semibold">{tr('Code')}</th>
                    <th className="py-2"><span className="sr-only">{tr('Edit')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice(0, SHOWN).map((p) => (
                    <tr key={p.id} className="border-t border-line align-top">
                      <td data-label={tr('Product')} className="py-2 pr-3 text-ink">
                        {p.images?.[0] && <img src={`/api/catalog/images/${p.images[0]}`} alt="" className="mb-1 h-12 w-12 rounded-lg object-cover" />}
                        <span className="font-semibold">{p.name}</span>
                        {p.variations?.length > 0 && <span className="block text-xs text-muted">{tr('{n} variations', { n: p.variations.length })}</span>}
                        {p.description && <span className="block max-w-md text-xs text-muted">{p.description}</span>}
                      </td>
                      <td data-label={tr('Price')} className="py-2 pr-3 tabular-nums">{p.price !== null ? taka(p.price) : p.priceText || '—'}</td>
                      <td data-label={tr('Stock')} className="py-2 pr-3">{stock(p)}</td>
                      <td data-label={tr('Code')} className="py-2 pr-3 text-muted">{p.sku || '—'}</td>
                      <td className="py-2">
                        {p.manual && (
                          <span className="flex justify-end gap-1">
                            <button type="button" aria-label={tr('Edit')} onClick={() => { setEditing(p); window.scrollTo(0, 0); }} className="btn-ghost px-3">
                              <LuPencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button type="button" aria-label={tr('Delete')} disabled={busy} onClick={() => window.confirm(tr('Delete this product?')) && run(() => api.delete(`/catalog/products/${p.id}`), tr('Removed'))} className="btn-ghost px-3">
                              <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {matches.length > SHOWN && <p className="mt-3 text-xs text-muted">{tr('Showing {n} of {total}. Search to find others.', { n: SHOWN, total: matches.length })}</p>}
            {!matches.length && <p className="mt-3 text-sm text-muted">{tr('No matching products.')}</p>}
          </>
        )}
      </Card>
    </div>
  );
}
