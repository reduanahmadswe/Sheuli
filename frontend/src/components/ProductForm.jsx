// Add or edit one product by hand: prices, stock, photos, variations and
// bulk prices.
import { useState } from 'react';
import { LuImagePlus, LuPlus, LuTrash2, LuX } from 'react-icons/lu';
import api from '../lib/api.js';
import { Card, errorText } from './ShopCard.jsx';
import { shrinkPhoto } from '../lib/photo.js';
import { tr } from '../lib/i18n.js';

const blankVariation = () => ({ color: '', size: '', sku: '', price: '', stock: '', images: [] });
const show = (v) => (v === null || v === undefined ? '' : String(v));

function startForm(p) {
  return {
    name: p?.name || '',
    description: p?.description || '',
    price: show(p?.basePrice),
    stock: show(p?.quantity),
    regularPrice: show(p?.regularPrice),
    flashPrice: show(p?.flashPrice),
    brand: p?.brand || '',
    category: p?.category || '',
    sku: p?.sku || '',
    freeDelivery: Boolean(p?.freeDelivery),
    tags: (p?.tags || []).join(', '),
    images: p?.images || [],
    variations: (p?.variations || []).map((v) => ({ ...v, price: show(v.price), stock: show(v.stock) })),
    discounts: (p?.discounts || []).map((d) => ({ minQty: show(d.minQty), price: show(d.price) }))
  };
}

function Field({ label, hint, wide, ...props }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="label">{label}</span>
      {props.rows ? <textarea className="input resize-y" {...props} /> : <input className="input" {...props} />}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

function Photos({ names, max, onChange, onError }) {
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const files = [...(e.target.files || [])].slice(0, max - names.length);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    const added = [];
    try {
      for (const file of files) {
        const { data } = await api.post('/catalog/images', await shrinkPhoto(file), { headers: { 'Content-Type': 'application/octet-stream' }, timeout: 60000 });
        added.push(data.name);
      }
    } catch (err) {
      onError(errorText(err));
    } finally {
      if (added.length) onChange([...names, ...added]);
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {names.map((name) => (
        <span key={name} className="relative">
          <img src={`/api/catalog/images/${name}`} alt="" className="h-16 w-16 rounded-xl border border-line object-cover" />
          <button type="button" aria-label={tr('Remove photo')} onClick={() => onChange(names.filter((n) => n !== name))} className="absolute -right-1.5 -top-1.5 rounded-full border border-line bg-card p-1 text-ink">
            <LuX className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      {names.length < max && (
        <label className={`btn-secondary cursor-pointer px-3 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
          <LuImagePlus className="h-4 w-4" aria-hidden="true" />
          {busy ? tr('Loading…') : tr('Add photos')}
          <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={add} />
        </label>
      )}
    </div>
  );
}

export default function ProductForm({ product, busy, onSave, onCancel, onError }) {
  const [form, setForm] = useState(() => startForm(product));
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const bind = (key) => ({ value: form[key], onChange: (e) => set(key, e.target.value) });
  const setRow = (list, index, patch) => setForm((f) => ({ ...f, [list]: f[list].map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const dropRow = (list, index) => setForm((f) => ({ ...f, [list]: f[list].filter((_, i) => i !== index) }));
  const varied = form.variations.length > 0;

  const [suggesting, setSuggesting] = useState(false);
  const suggest = async () => {
    setSuggesting(true);
    try {
      const { name, category, brand, description } = form;
      const { data } = await api.post('/catalog/tags', { name, category, brand, description }, { timeout: 60000 });
      setForm((f) => {
        const own = f.tags.split(',').map((t) => t.trim()).filter(Boolean);
        return { ...f, tags: [...new Set([...own, ...data.tags])].slice(0, 15).join(', ') };
      });
    } catch (err) {
      onError(errorText(err));
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <Card title={product ? tr('Edit product') : tr('Create product')}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field wide label={`${tr('Product name')} *`} required maxLength={150} {...bind('name')} />
          <Field wide label={`${tr('Description')} *`} required rows={3} maxLength={2000} {...bind('description')} />
          <Field label={`${tr('Price')} *`} required inputMode="decimal" {...bind('price')} />
          {!varied && <Field label={`${tr('Total stock')} *`} required inputMode="numeric" {...bind('stock')} />}
          <Field label={tr('Regular price (struck-through)')} inputMode="decimal" {...bind('regularPrice')} />
          <Field label={tr('Flash price')} inputMode="decimal" hint={tr('While filled in, this is the price customers get.')} {...bind('flashPrice')} />
          <Field label={tr('Brand')} maxLength={60} {...bind('brand')} />
          <Field label={tr('Category')} maxLength={60} {...bind('category')} />
          <Field label={tr('Code (SKU)')} maxLength={40} {...bind('sku')} />
          <div>
            <Field label={tr('Tags')} hint={tr('Separate with commas: warranty, cotton')} {...bind('tags')} />
            <button type="button" onClick={suggest} disabled={suggesting || !form.name.trim()} className="btn-secondary mt-2 px-4 text-xs">
              {suggesting ? tr('Writing…') : tr('Suggest tags with AI')}
            </button>
          </div>
        </div>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-600" checked={form.freeDelivery} onChange={(e) => set('freeDelivery', e.target.checked)} />
          <span>
            <span className="block text-sm font-semibold text-ink">{tr('Free delivery on this product')}</span>
            <span className="block text-xs text-muted">{tr('Only for products you really ship free.')}</span>
          </span>
        </label>
        <div>
          <p className="label">{tr('Product photos')}</p>
          <Photos names={form.images} max={8} onChange={(v) => set('images', v)} onError={onError} />
        </div>

        <fieldset className="space-y-3 border-t border-line pt-3">
          <legend className="sr-only">{tr('Variations')}</legend>
          <p className="text-sm font-semibold text-ink">{tr('Variations (optional)')}</p>
          {form.variations.map((v, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-line p-3">
              <div className="grid gap-2 sm:grid-cols-5">
                {[['color', tr('Color')], ['size', tr('Size')], ['sku', 'SKU'], ['price', tr('Different price')], ['stock', `${tr('Stock')} *`]].map(([key, label]) => (
                  <Field key={key} label={label} required={key === 'stock'} value={v[key]} onChange={(e) => setRow('variations', i, { [key]: e.target.value })} />
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Photos names={v.images || []} max={4} onChange={(images) => setRow('variations', i, { images })} onError={onError} />
                <button type="button" onClick={() => dropRow('variations', i)} className="btn-ghost px-3">
                  <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                  {tr('Remove')}
                </button>
              </div>
            </div>
          ))}
          <button type="button" onClick={() => set('variations', [...form.variations, blankVariation()])} className="btn-secondary px-3">
            <LuPlus className="h-4 w-4" aria-hidden="true" />
            {tr('Add variation')}
          </button>
        </fieldset>

        <fieldset className="space-y-2 border-t border-line pt-3">
          <legend className="sr-only">{tr('Bulk prices')}</legend>
          <p className="text-sm font-semibold text-ink">{tr('Bulk prices (optional)')}</p>
          {form.discounts.map((d, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Field label={tr('From this many pieces')} required inputMode="numeric" value={d.minQty} onChange={(e) => setRow('discounts', i, { minQty: e.target.value })} />
              <Field label={tr('Price per piece')} required inputMode="decimal" value={d.price} onChange={(e) => setRow('discounts', i, { price: e.target.value })} />
              <button type="button" aria-label={tr('Remove')} onClick={() => dropRow('discounts', i)} className="btn-ghost px-3">
                <LuTrash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          {form.discounts.length < 5 && (
            <button type="button" onClick={() => set('discounts', [...form.discounts, { minQty: '', price: '' }])} className="btn-secondary px-3">
              <LuPlus className="h-4 w-4" aria-hidden="true" />
              {tr('Add bulk price')}
            </button>
          )}
        </fieldset>

        <div className="flex gap-2 border-t border-line pt-3">
          <button type="submit" disabled={busy} className="btn-primary px-6">{product ? tr('Save') : tr('Create product')}</button>
          <button type="button" onClick={onCancel} className="btn-secondary px-4">{tr('Cancel')}</button>
        </div>
      </form>
    </Card>
  );
}
