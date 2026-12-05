// Orders the assistant took from customers, and what it asks them for.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import GoogleButton from '../components/GoogleButton.jsx';
import { Card, Notice, errorText, taka } from '../components/ShopCard.jsx';
import { shopSymbol } from '../lib/account.js';
import { googleUrl } from '../lib/google.js';
import { channelName } from '../lib/formatContact.js';
import { tr, dateLocale } from '../lib/i18n.js';

const STATUSES = [
  ['new', tr('New')],
  ['confirmed', tr('Confirmed')],
  ['delivered', tr('Delivered')],
  ['cancelled', tr('Cancelled')]
];
const COLLECT = [
  ['name', tr('Name')],
  ['phone', tr('Phone number')],
  ['address', tr('Delivery address')]
];
const PAGE = 100;

function Check({ label, hint, ...props }) {
  return (
    <label className="flex min-h-[40px] cursor-pointer items-start gap-3 py-1">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-600" {...props} />
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function OrderSettings({ info, busy, onSave }) {
  const { settings, productCount, sheet } = info;
  const [extra, setExtra] = useState(settings.extraFields.join(', '));
  const [prefix, setPrefix] = useState(settings.idPrefix);
  const [start, setStart] = useState(String(settings.idStart));
  const [rules, setRules] = useState(settings.rules);
  const [delivery, setDelivery] = useState({ ...settings.delivery, inside: settings.delivery.inside ?? '', outside: settings.delivery.outside ?? '' });
  const bind = (key) => ({ value: delivery[key], onChange: (e) => setDelivery({ ...delivery, [key]: e.target.value }) });

  return (
    <Card title={tr('Taking orders')} hint={tr('Product and quantity are always asked. The customer confirms before an order is saved.')}>
      <form
        className="mb-4 space-y-3 border-b border-line pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ delivery });
        }}
      >
        <p className="text-sm font-semibold text-ink">{tr('Delivery charge and time')}</p>
        <p className="text-xs text-muted">{tr('Your assistant tells customers exactly this, and adds the charge to their order.')}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">{tr('Your delivery area')}</span>
            <input className="input" maxLength={40} placeholder="Dhaka" {...bind('area')} />
          </label>
          <label>
            <span className="label">{tr('Charge inside the area ({symbol})', { symbol: shopSymbol().trim() })}</span>
            <input className="input" inputMode="numeric" placeholder="60" {...bind('inside')} />
          </label>
          <label>
            <span className="label">{tr('Charge outside the area ({symbol})', { symbol: shopSymbol().trim() })}</span>
            <input className="input" inputMode="numeric" placeholder="120" {...bind('outside')} />
          </label>
        </div>
        <label className="block">
          <span className="label">{tr('Delivery time')}</span>
          <input className="input" maxLength={200} placeholder={tr('Inside Dhaka 1–2 days, outside 3–5 days')} {...bind('time')} />
        </label>
        <button type="submit" disabled={busy} className="btn-primary px-5">{tr('Save delivery')}</button>
      </form>
      <div className="space-y-2">
        <Check label={tr('Take orders in chat')} checked={settings.enabled} disabled={busy} onChange={(e) => onSave({ enabled: e.target.checked })} />
        {!productCount && (
          <p className="text-sm text-muted">
            {tr('Add your products first.')} <Link to="/products" className="font-semibold text-accent-strong underline">{tr('Products')}</Link>
          </p>
        )}
        {settings.enabled && (
          <>
            <Check
              label={tr('Send the invoice automatically after an order')}
              hint={tr('The customer gets it in the same chat. Not sent while a price still has to be confirmed.')}
              checked={settings.autoInvoice}
              disabled={busy}
              onChange={(e) => onSave({ autoInvoice: e.target.checked })}
            />
            <fieldset className="flex flex-wrap gap-x-6">
              <legend className="mb-1 text-xs font-semibold text-muted">{tr('Also ask for')}</legend>
              {COLLECT.map(([key, label]) => (
                <Check key={key} label={label} checked={settings.collect[key]} disabled={busy} onChange={(e) => onSave({ collect: { [key]: e.target.checked } })} />
              ))}
            </fieldset>
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                onSave({ extraFields: extra.split(',').map((s) => s.trim()).filter(Boolean) });
              }}
            >
              <label className="flex-1">
                <span className="label">{tr('Other details to ask (up to 8, separated by commas)')}</span>
                <input className="input" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={tr('Size, Delivery time')} />
              </label>
              <button type="submit" disabled={busy} className="btn-secondary px-4">{tr('Save')}</button>
            </form>
            <form
              className="space-y-3 border-t border-line pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                onSave({ idPrefix: prefix, idStart: start, rules });
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className="label">{tr('Order ID prefix')}</span>
                  <input className="input" value={prefix} maxLength={10} onChange={(e) => setPrefix(e.target.value)} placeholder="SH-" />
                </label>
                <label>
                  <span className="label">{tr('First order number')}</span>
                  <input className="input" inputMode="numeric" value={start} onChange={(e) => setStart(e.target.value)} placeholder="1001" />
                </label>
              </div>
              <p className="text-xs text-muted">{tr('The next order ID will look like {id}. Numbers only go up.', { id: `${prefix}${start || 1}` })}</p>
              <label className="block">
                <span className="label">{tr('Your order rules, in your own words')}</span>
                <textarea
                  className="input min-h-[120px]"
                  maxLength={2000}
                  value={rules}
                  onChange={(e) => setRules(e.target.value)}
                  placeholder={tr('Delivery in Dhaka 70 taka, outside 130 taka. Advance 200 taka by bKash for outside Dhaka. Ask the size for clothes.')}
                />
              </label>
              <button type="submit" disabled={busy} className="btn-primary px-5">{tr('Save')}</button>
            </form>
            {sheet.selected && (
              <>
                <Check
                  label={tr('Add each order to an “Orders” tab in my Google Sheet')}
                  checked={settings.appendToSheet}
                  disabled={busy}
                  onChange={(e) => onSave({ appendToSheet: e.target.checked })}
                />
                {settings.appendToSheet && !sheet.canWrite && (
                  <div className="space-y-2">
                    <p className="text-sm text-muted">{tr('Google needs one more permission to write to your sheet.')}</p>
                    <GoogleButton href={googleUrl('sheets_orders')} className="sm:!w-auto sm:px-6">{tr('Allow writing to Sheets')}</GoogleButton>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function OrderCard({ order, busy, onStatus, onRetry }) {
  const when = new Date(`${order.createdAt.replace(' ', 'T')}Z`).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <article className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-ink">
            #{order.number} · {order.contactName || order.fields.find((f) => f.key === 'name')?.value || tr('Customer')}
          </h3>
          <p className="text-xs text-muted">
            {channelName(order.contactId)} · {when}
          </p>
        </div>
        <select className="input w-40" aria-label={tr('Order status')} disabled={busy} value={order.status} onChange={(e) => onStatus(order.id, e.target.value)}>
          {STATUSES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      <ul className="mt-3 space-y-1 text-sm text-ink">
        {order.items.map((i) => (
          <li key={`${i.name}-${i.sku}`} className="flex justify-between gap-3">
            <span>{i.name} × {i.quantity}</span>
            <span className="tabular-nums">{i.unitPrice === null ? tr('Price to be confirmed') : taka(i.unitPrice * i.quantity)}</span>
          </li>
        ))}
        {order.delivery !== null && (
          <li className="flex justify-between gap-3 text-muted">
            <span>{tr('Delivery charge')}</span>
            <span className="tabular-nums">{taka(order.delivery)}</span>
          </li>
        )}
        {order.total !== null && (
          <li className="flex justify-between gap-3 border-t border-line pt-1 font-semibold">
            <span>{tr('Total')}</span>
            <span className="tabular-nums">{taka(order.total)}</span>
          </li>
        )}
      </ul>
      <dl className="mt-3 space-y-0.5 text-sm text-muted">
        {order.fields.map((f) => (
          <div key={f.key}>
            <dt className="inline font-semibold">{tr(f.label)}: </dt>
            <dd className="inline break-words">{f.value}</dd>
          </div>
        ))}
      </dl>
      <Link to={`/invoices?order=${order.id}`} className="btn-secondary mt-3 px-4">{tr('Create invoice')}</Link>
      {order.sheetStatus === 'added' && <p className="mt-2 text-xs text-muted">{tr('Added to Google Sheet')}</p>}
      {order.sheetStatus === 'failed' && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-700 dark:text-red-300">
          {tr('Not added to Google Sheet')}: {tr(order.sheetError)}
          <button type="button" disabled={busy} onClick={() => onRetry(order.id)} className="btn-secondary px-3">{tr('Try again')}</button>
        </p>
      )}
    </article>
  );
}

export default function Orders() {
  const [info, setInfo] = useState(null);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    const res = await api.get('/orders', { params: { status: status || undefined, offset: page * PAGE } });
    setData(res.data);
  }, [status, page]);

  const fail = (err) => setNotice({ text: errorText(err), error: true });

  useEffect(() => {
    api.get('/orders/settings').then((res) => setInfo(res.data)).catch(fail);
  }, []);

  useEffect(() => {
    load().catch(fail);
    const socket = getSocket();
    const refresh = () => load().catch(() => {});
    socket.on('orders:updated', refresh);
    return () => socket.off('orders:updated', refresh);
  }, [load]);

  const run = async (request, done = tr('Saved')) => {
    setBusy(true);
    setNotice(null);
    try {
      await request();
      setNotice({ text: done });
    } catch (err) {
      fail(err);
    } finally {
      await load().catch(() => {});
      setBusy(false);
    }
  };

  if (!info || !data) return notice ? <Notice notice={notice} /> : <p className="animate-pulse text-muted">{tr('Loading…')}</p>;

  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
  const tabs = [['', tr('All'), total], ...STATUSES.map(([value, label]) => [value, label, data.counts[value]])];

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="page-title">{tr('Orders')}</h1>
        <p className="page-lede">{tr('Orders your assistant took in chat, newest first.')}</p>
      </div>
      <Notice notice={notice} />
      <div className="flex flex-wrap gap-2">
        {tabs.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => {
              setStatus(value);
              setPage(0);
            }}
            className={`min-h-[40px] rounded-full border px-4 text-sm font-semibold ${status === value ? 'border-saffron bg-saffron/10 text-ink' : 'border-line text-muted'}`}
          >
            {label} ({count})
          </button>
        ))}
      </div>
      {!data.orders.length && (
        <p className="card p-4 text-sm text-muted">
          {status ? tr('No orders with this status.') : tr('No orders yet. When a customer confirms an order in chat, it shows up here.')}
        </p>
      )}
      {data.orders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          busy={busy}
          onStatus={(id, next) => run(() => api.patch(`/orders/${id}`, { status: next }))}
          onRetry={(id) => run(() => api.post(`/orders/${id}/sheet`), tr('Added to Google Sheet'))}
        />
      ))}
      {(page > 0 || data.orders.length === PAGE) && (
        <div className="flex justify-between">
          <button type="button" className="btn-secondary px-4" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{tr('Newer')}</button>
          <button type="button" className="btn-secondary px-4" disabled={data.orders.length < PAGE} onClick={() => setPage((p) => p + 1)}>{tr('Older')}</button>
        </div>
      )}
      <OrderSettings
        key={[info.settings.extraFields.join('|'), info.settings.idPrefix, info.settings.idStart, info.settings.rules, JSON.stringify(info.settings.delivery)].join('~')}
        info={info}
        busy={busy}
        onSave={(changes) => run(async () => setInfo((await api.put('/orders/settings', changes)).data))}
      />
    </div>
  );
}
