// Make an invoice, print it, or send it to the customer's chat.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LuPlus, LuPrinter, LuSend, LuTrash2 } from 'react-icons/lu';
import api from '../lib/api.js';
import { Card, Notice, errorText, taka } from '../components/ShopCard.jsx';
import { channelName, getDisplayName } from '../lib/formatContact.js';
import { tr, dateLocale } from '../lib/i18n.js';

const blankItem = () => ({ name: '', quantity: '1', rate: '' });
const blankForm = () => ({ contactId: '', customer: { name: '', phone: '', address: '' }, items: [blankItem()], discount: '', delivery: '', note: '' });
const num = (v) => Number(v) || 0;
const contactLabel = (c) => `${getDisplayName(c.name, c.number, c.id)} · ${channelName(c.id)}`;

// The printed sheet is white in both themes.
function Sheet({ invoice, settings, business }) {
  const subtotal = invoice.items.reduce((t, i) => t + num(i.rate) * num(i.quantity), 0);
  const total = Math.max(0, subtotal - num(invoice.discount) + num(invoice.delivery));
  const when = invoice.createdAt ? new Date(`${invoice.createdAt.replace(' ', 'T')}Z`) : new Date();
  const sum = (label, value, strong) => (
    <div className={`flex justify-between gap-4 ${strong ? 'border-t-2 border-blue-700 pt-1 text-base font-bold text-blue-700' : ''}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
  return (
    <div className="invoice-sheet rounded-xl border border-line bg-white p-5 text-sm text-slate-900">
      <div className="flex items-start justify-between gap-4 border-b-4 border-blue-700 pb-3">
        <div className="min-w-0">
          <p className="break-words text-xl font-bold text-blue-700">{business?.name || tr('Your business')}</p>
          <p className="text-xs text-slate-600">{[business?.phone, business?.email, business?.address].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold tracking-wide text-blue-700">INVOICE</p>
          <p className="font-semibold">{invoice.number || `${settings.prefix ? `${settings.prefix}-` : ''}1001`}</p>
          <p className="text-xs text-slate-600">{when.toLocaleDateString(dateLocale)}</p>
        </div>
      </div>
      <div className="py-3">
        <p className="text-xs font-semibold uppercase text-slate-500">{tr('Bill to')}</p>
        <p className="font-semibold">{invoice.customer.name || tr('Customer')}</p>
        <p className="text-slate-700">{invoice.customer.phone}</p>
        <p className="break-words text-slate-700">{invoice.customer.address}</p>
      </div>
      <table className="w-full text-left">
        <thead className="bg-blue-700 text-xs text-white">
          <tr>
            <th className="p-2">{tr('Description')}</th>
            <th className="p-2 text-right">{tr('Qty')}</th>
            <th className="p-2 text-right">{tr('Rate')}</th>
            <th className="p-2 text-right">{tr('Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((i, index) => (
            <tr key={index} className="border-b border-slate-200 align-top">
              <td className="break-words p-2">{i.name || '—'}</td>
              <td className="p-2 text-right tabular-nums">{i.quantity}</td>
              <td className="p-2 text-right tabular-nums">{taka(num(i.rate))}</td>
              <td className="p-2 text-right tabular-nums">{taka(num(i.rate) * num(i.quantity))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-3 max-w-[16rem] space-y-1">
        {sum(tr('Subtotal'), taka(subtotal))}
        {num(invoice.discount) > 0 && sum(tr('Discount'), `-${taka(num(invoice.discount))}`)}
        {num(invoice.delivery) > 0 && sum(tr('Delivery'), taka(num(invoice.delivery)))}
        {sum(tr('Total'), taka(total), true)}
      </div>
      {[invoice.note, settings.footer, settings.terms].filter(Boolean).map((t, i) => (
        <p key={i} className="mt-3 whitespace-pre-line break-words text-xs text-slate-600">{t}</p>
      ))}
    </div>
  );
}

function Settings({ settings, busy, onChange, onSave }) {
  const bind = (key) => ({ value: settings[key], onChange: (e) => onChange({ ...settings, [key]: e.target.value }) });
  return (
    <Card title={tr('Invoice settings')} hint={tr('Your business name and contact details come from Account & connections.')}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <label className="block">
          <span className="label">{tr('Invoice number prefix')}</span>
          <input className="input sm:max-w-[12rem]" maxLength={10} {...bind('prefix')} />
        </label>
        <label className="block">
          <span className="label">{tr('Footer note')}</span>
          <textarea className="input" rows={2} maxLength={300} placeholder={tr('Thank you for your order!')} {...bind('footer')} />
        </label>
        <label className="block">
          <span className="label">{tr('Terms and conditions')}</span>
          <textarea className="input" rows={3} maxLength={600} {...bind('terms')} />
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-600" checked={settings.pdf} onChange={(e) => onChange({ ...settings, pdf: e.target.checked })} />
          <span>
            <span className="block text-sm font-semibold text-ink">{tr('Send invoices as a PDF')}</span>
            <span className="block text-xs text-muted">{tr('Sent as text if the chat cannot take a file, such as Instagram or your website.')}</span>
          </span>
        </label>
        <button type="submit" disabled={busy} className="btn-primary px-5">{tr('Save')}</button>
      </form>
    </Card>
  );
}

export default function Invoices() {
  const [params, setParams] = useSearchParams();
  const [info, setInfo] = useState(null);
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(blankForm);
  const [shownId, setShownId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const take = useCallback((data) => {
    setInfo(data);
    setSettings(data.settings);
  }, []);

  useEffect(() => {
    api.get('/invoices').then(({ data }) => take(data)).catch((err) => setNotice({ text: errorText(err), error: true }));
  }, [take]);

  const orderId = params.get('order');
  useEffect(() => {
    if (!orderId) return;
    api
      .get(`/invoices/from-order/${encodeURIComponent(orderId)}`)
      .then(({ data }) => setForm({ ...blankForm(), ...data, items: data.items.map((i) => ({ name: i.name, quantity: String(i.quantity), rate: String(i.rate) })) }))
      .catch((err) => setNotice({ text: errorText(err), error: true }));
  }, [orderId]);

  const run = async (request, done) => {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await request();
      take(data);
      setNotice({ text: done });
      return data;
    } catch (err) {
      setNotice({ text: errorText(err), error: true });
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (!info || !settings) return notice ? <Notice notice={notice} /> : <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const setCustomer = (key, value) => setForm((f) => ({ ...f, customer: { ...f.customer, [key]: value } }));
  const setItem = (index, patch) => setForm((f) => ({ ...f, items: f.items.map((i, n) => (n === index ? { ...i, ...patch } : i)) }));
  const pickProduct = (index, name) => {
    const found = info.products.find((p) => p.name === name);
    setItem(index, found && found.price !== null ? { name, rate: String(found.price) } : { name });
  };
  const pickContact = (id) => {
    const c = info.contacts.find((x) => x.id === id);
    setForm((f) => ({ ...f, contactId: id, customer: c && !f.customer.name ? { ...f.customer, name: getDisplayName(c.name, c.number, c.id), phone: c.number || '' } : f.customer }));
  };
  const shown = info.invoices.find((i) => i.id === shownId);

  const create = async (e) => {
    e.preventDefault();
    const data = await run(() => api.post('/invoices', form), tr('Invoice created. Print it or send it below.'));
    if (!data) return;
    setForm(blankForm());
    setShownId(data.invoice.id);
    if (orderId) setParams({}, { replace: true });
  };

  const send = (invoice) => {
    const to = invoice.contactId || form.contactId;
    if (!to) {
      setNotice({ text: tr('Choose which chat to send it to.'), error: true });
      return;
    }
    if (window.confirm(tr('Send invoice {n} to this customer now?', { n: invoice.number }))) run(() => api.post(`/invoices/${invoice.id}/send`, { contactId: to }), tr('Invoice sent.'));
  };

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="page-title">{tr('Invoices')}</h1>
        <p className="page-lede">{tr('Make an invoice, print it, or send it to the customer’s chat.')}</p>
      </div>
      <Notice notice={notice} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={tr('New invoice')}>
          <form className="space-y-3" onSubmit={create}>
            <label className="block">
              <span className="label">{tr('Send to chat')}</span>
              <select className="input" value={form.contactId} onChange={(e) => pickContact(e.target.value)}>
                <option value="">{tr('No chat selected')}</option>
                {info.contacts.map((c) => (
                  <option key={c.id} value={c.id}>{contactLabel(c)}</option>
                ))}
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="input" required maxLength={80} aria-label={tr('Customer name')} placeholder={tr('Customer name')} value={form.customer.name} onChange={(e) => setCustomer('name', e.target.value)} />
              <input className="input" maxLength={30} aria-label={tr('Phone number')} placeholder={tr('Phone number')} value={form.customer.phone} onChange={(e) => setCustomer('phone', e.target.value)} />
              <input className="input sm:col-span-2" maxLength={200} aria-label={tr('Delivery address')} placeholder={tr('Delivery address')} value={form.customer.address} onChange={(e) => setCustomer('address', e.target.value)} />
            </div>
            <datalist id="invoice-products">
              {info.products.map((p) => <option key={p.name} value={p.name} />)}
            </datalist>
            {form.items.map((item, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <input className="input min-w-[10rem] flex-1" required list="invoice-products" aria-label={tr('Item')} placeholder={tr('Item')} value={item.name} onChange={(e) => pickProduct(i, e.target.value)} />
                <input className="input !w-20" required inputMode="numeric" aria-label={tr('Qty')} placeholder={tr('Qty')} value={item.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />
                <input className="input !w-28" required inputMode="decimal" aria-label={tr('Rate')} placeholder={tr('Rate')} value={item.rate} onChange={(e) => setItem(i, { rate: e.target.value })} />
                {form.items.length > 1 && (
                  <button type="button" aria-label={tr('Remove')} onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, n) => n !== i) }))} className="btn-ghost px-3">
                    <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            {form.items.length < 20 && (
              <button type="button" onClick={() => setForm((f) => ({ ...f, items: [...f.items, blankItem()] }))} className="btn-secondary px-3">
                <LuPlus className="h-4 w-4" aria-hidden="true" />
                {tr('Add item')}
              </button>
            )}
            <div className="grid grid-cols-2 gap-3">
              <input className="input" inputMode="decimal" aria-label={tr('Discount')} placeholder={tr('Discount')} value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
              <input className="input" inputMode="decimal" aria-label={tr('Delivery charge')} placeholder={tr('Delivery charge')} value={form.delivery} onChange={(e) => setForm({ ...form, delivery: e.target.value })} />
            </div>
            <input className="input" maxLength={300} aria-label={tr('Note')} placeholder={tr('Note')} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <button type="submit" disabled={busy} className="btn-primary px-6">{tr('Create invoice')}</button>
          </form>
        </Card>

        <Card
          title={shown ? shown.number : tr('Preview')}
          action={
            <button type="button" onClick={() => window.print()} className="btn-secondary px-3">
              <LuPrinter className="h-4 w-4" aria-hidden="true" />
              {tr('Print or save PDF')}
            </button>
          }
        >
          <Sheet invoice={shown || form} settings={settings} business={info.business} />
          {shown && (
            <button type="button" onClick={() => setShownId(null)} className="btn-ghost mt-2 px-3">{tr('Back to the new invoice')}</button>
          )}
        </Card>
      </div>

      <Card title={`${tr('Saved invoices')} (${info.invoices.length})`}>
        {!info.invoices.length && <p className="text-sm text-muted">{tr('No invoices yet.')}</p>}
        <ul className="divide-y divide-line">
          {info.invoices.map((invoice) => (
            <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <button type="button" onClick={() => setShownId(invoice.id)} className="min-w-0 text-left">
                <span className="block text-sm font-semibold text-ink">{invoice.number} · {invoice.customer.name}</span>
                <span className="block text-xs text-muted">{taka(invoice.total)} · {invoice.sentAt ? tr('Sent') : tr('Not sent')}</span>
              </button>
              <span className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => { setShownId(invoice.id); send(invoice); }} className="btn-primary px-3">
                  <LuSend className="h-4 w-4" aria-hidden="true" />
                  {tr('Send')}
                </button>
                <button type="button" disabled={busy} aria-label={tr('Delete')} onClick={() => window.confirm(tr('Delete this invoice?')) && run(() => api.delete(`/invoices/${invoice.id}`), tr('Removed'))} className="btn-ghost px-3">
                  <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Settings
        settings={settings}
        busy={busy}
        onChange={setSettings}
        onSave={() => run(() => api.put('/invoices/settings', settings), tr('Saved'))}
      />
    </div>
  );
}
