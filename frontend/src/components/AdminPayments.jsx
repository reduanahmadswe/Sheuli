import { useCallback, useEffect, useRef, useState } from 'react';
import { LuCheck, LuX, LuPlus, LuTrash2, LuUpload, LuPencil } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr, dateLocale } from '../lib/i18n.js';

// Super admin: payment numbers and QR codes, credit packages, and the queue
// of payments users have sent (backend/billing.js).

const KINDS = [
  { value: 'banglaqr', label: 'Bangla QR', dot: '#C62828' },
  { value: 'bkash', label: 'bKash', dot: '#E2136E' },
  { value: 'nagad', label: 'Nagad', dot: '#F6921E' },
  { value: 'rocket', label: 'Rocket', dot: '#8C3494' },
  { value: 'bank', label: tr('Bank transfer'), dot: 'rgb(var(--muted))' }
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.value, k]));
const TYPES = [
  { value: 'merchant', label: tr('Merchant (Payment)') },
  { value: 'personal', label: tr('Personal (Send Money)') },
  { value: 'agent', label: tr('Agent (Cash Out)') },
  { value: 'bank', label: tr('Bank account') }
];
const FILTERS = [
  { value: 'pending', label: tr('Waiting') },
  { value: 'approved', label: tr('Approved') },
  { value: 'rejected', label: tr('Rejected') },
  { value: '', label: tr('All') }
];

const taka = (n) => `৳${Number(n).toLocaleString('en-IN')}`;
const pts = (n) => `${Number(n).toLocaleString('en-IN')} ${tr('points')}`;
// Same formula as backend/billing.js priceFor(), for the live preview only.
function previewPrice(points, pricing) {
  if (!pricing || !(points > 0)) return null;
  const subtotal = Math.round((points / pricing.pointsPerUsd) * pricing.takaPerUsd * (1 + pricing.margin) * 100) / 100;
  const vat = Math.round(subtotal * pricing.vat * 100) / 100;
  return Math.ceil(Math.round((subtotal + vat) * 100) / 100);
}
const when = (s) =>
  new Date(`${String(s).replace(' ', 'T')}Z`).toLocaleString(dateLocale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const SMALL = 'btn-secondary min-h-[36px] px-3 text-xs sm:min-h-[36px]';

function Panel({ title, action, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

// One payment waiting for a decision. Rejecting asks for a reason the user will see.
function RequestRow({ r, onReview }) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const pending = r.status === 'pending';

  return (
    <li className="py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-ink">
            <span className="tabular-nums">{taka(r.priceBdt)}</span> → <span className="tabular-nums">{pts(r.points)}</span>
            <span className="ml-2 font-normal text-muted">{r.userName ? `${r.userName} · ` : ''}{r.userEmail || tr('Deleted account')}</span>
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: KIND[r.methodKind]?.dot }} aria-hidden="true" />
              {r.methodLabel}
            </span>
            <span>
              {tr('TrxID')} <span className="select-all font-mono text-ink">{r.trxId}</span>
            </span>
            <span>
              {tr('From')} <span className="select-all font-mono text-ink">{r.sender}</span>
            </span>
            <span>{when(r.createdAt)}</span>
          </p>
          {!pending && (
            <p className={`mt-1 text-xs ${r.status === 'approved' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
              {r.status === 'approved' ? tr('Approved') : tr('Rejected')}
              {r.reviewedAt ? ` · ${when(r.reviewedAt)}` : ''}
              {r.adminNote ? ` · ${r.adminNote}` : ''}
            </p>
          )}
        </div>
        {pending && !rejecting && (
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => onReview(r, true)} className="btn-primary min-h-[36px] px-3 text-xs sm:min-h-[36px]">
              <LuCheck className="h-4 w-4" aria-hidden="true" />
              {tr('Approve')} · {pts(r.points)}
            </button>
            <button type="button" onClick={() => setRejecting(true)} className={SMALL}>
              <LuX className="h-4 w-4" aria-hidden="true" />
              {tr('Reject')}
            </button>
          </div>
        )}
      </div>
      {pending && rejecting && (
        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            onReview(r, false, note);
          }}
        >
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={tr('Reason the user will see, e.g. No payment with this TrxID')}
            className="input"
            maxLength={300}
            autoFocus
          />
          <div className="flex shrink-0 gap-2">
            <button type="submit" disabled={!note.trim()} className="btn min-h-[40px] bg-red-600 px-3 text-xs text-white hover:bg-red-700">
              {tr('Reject payment')}
            </button>
            <button type="button" onClick={() => setRejecting(false)} className={SMALL}>
              {tr('Cancel')}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

const EMPTY_METHOD = { kind: 'bkash', label: 'bKash', accountName: '', accountNumber: '', accountType: 'merchant', instructions: '', enabled: true };

function MethodForm({ initial, onSave, onCancel }) {
  const [m, setM] = useState(initial);
  const set = (k) => (e) => setM({ ...m, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(m);
      }}
      className="grid gap-3 rounded-xl border border-line bg-soft p-4 sm:grid-cols-2"
    >
      <label className="block">
        <span className="label">{tr('Method')}</span>
        <select
          value={m.kind}
          onChange={(e) => {
            const kind = e.target.value;
            setM({ ...m, kind, label: KIND[kind].label, accountType: kind === 'bank' ? 'bank' : m.accountType === 'bank' ? 'merchant' : m.accountType });
          }}
          className="input"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">{tr('Name shown to users')}</span>
        <input value={m.label} onChange={set('label')} maxLength={60} className="input" />
      </label>
      <label className="block">
        <span className="label">{m.kind === 'bank' ? tr('Account number') : tr('Number')}</span>
        <input value={m.accountNumber} onChange={set('accountNumber')} maxLength={60} className="input font-mono" required />
      </label>
      <label className="block">
        <span className="label">{tr('Account type')}</span>
        <select value={m.accountType} onChange={set('accountType')} className="input">
          {TYPES.filter((t) => (m.kind === 'bank' ? t.value === 'bank' : t.value !== 'bank')).map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className="label">{tr('Account name')}</span>
        <input value={m.accountName} onChange={set('accountName')} maxLength={80} className="input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">{tr('Extra instructions')}</span>
        <textarea value={m.instructions} onChange={set('instructions')} rows={2} maxLength={1000} className="input" placeholder={tr('e.g. Bank name and branch, or a reference to write')} />
      </label>
      <label className="flex min-h-[40px] items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={m.enabled} onChange={set('enabled')} className="h-4 w-4 accent-[rgb(var(--accent))]" />
        {tr('Show to users')}
      </label>
      <div className="flex justify-end gap-2 sm:col-span-1">
        <button type="button" onClick={onCancel} className={SMALL}>
          {tr('Cancel')}
        </button>
        <button type="submit" className="btn-primary min-h-[36px] px-4 text-xs sm:min-h-[36px]">
          {tr('Save')}
        </button>
      </div>
    </form>
  );
}

function PackageForm({ initial, pricing, onSave, onCancel }) {
  const [p, setP] = useState(initial);
  const price = previewPrice(Number(p.points), pricing);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...p, points: Number(p.points) });
      }}
      className="grid gap-3 rounded-xl border border-line bg-soft p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
    >
      <label className="block">
        <span className="label">{tr('Points')}</span>
        <input type="number" min="1000" step="1000" value={p.points} onChange={(e) => setP({ ...p, points: e.target.value })} className="input tabular-nums" required />
        <span className="mt-1.5 block text-xs tabular-nums text-muted">
          {price ? tr('Users pay {price} (rate, margin and VAT included)', { price: taka(price) }) : tr('The price is worked out from the rate')}
        </span>
      </label>
      <label className="block">
        <span className="label">{tr('Label')}</span>
        <input value={p.label} onChange={(e) => setP({ ...p, label: e.target.value })} maxLength={40} className="input" placeholder={tr('e.g. Popular')} />
        <span className="mt-1.5 block text-xs text-transparent" aria-hidden="true">.</span>
      </label>
      <div className="flex gap-2 sm:mb-6">
        <button type="button" onClick={onCancel} className={SMALL}>
          {tr('Cancel')}
        </button>
        <button type="submit" className="btn-primary min-h-[36px] px-4 text-xs sm:min-h-[36px]">
          {tr('Save')}
        </button>
      </div>
    </form>
  );
}

export default function AdminPayments({ flash, onChange }) {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('pending');
  const [editing, setEditing] = useState(null); // { type: 'method' | 'package', item }
  const fileFor = useRef(null);
  const fileInput = useRef(null);

  const load = useCallback(() => {
    api
      .get('/admin/billing', { params: { status: filter } })
      .then(({ data: d }) => setData(d))
      .catch((err) => flash(tr(err.response?.data?.error || 'Could not load payments'), true));
  }, [filter, flash]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (request, success) => {
    try {
      await request();
      flash(success);
      setEditing(null);
      load();
      onChange?.();
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Something went wrong. Try again.'), true);
    }
  };

  const review = (r, approve, note = '') =>
    run(
      () => api.post(`/admin/billing/requests/${r.id}/${approve ? 'approve' : 'reject'}`, { note }),
      approve ? tr('{credit} added to {email}', { credit: pts(r.points), email: r.userEmail }) : tr('Payment rejected')
    );

  const saveMethod = (m) =>
    run(() => (m.id ? api.put(`/admin/billing/methods/${m.id}`, m) : api.post('/admin/billing/methods', m)), tr('Payment method saved'));
  const savePackage = (p) =>
    run(() => (p.id ? api.put(`/admin/billing/packages/${p.id}`, p) : api.post('/admin/billing/packages', p)), tr('Package saved'));

  const uploadQr = (e) => {
    const file = e.target.files?.[0];
    const id = fileFor.current;
    e.target.value = '';
    if (!file || !id) return;
    if (file.size > 1024 * 1024) {
      flash(tr('The image must be 1 MB or smaller.'), true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => run(() => api.post(`/admin/billing/methods/${id}/qr`, { image: reader.result }), tr('QR code uploaded'));
    reader.readAsDataURL(file);
  };

  if (!data) return <p className="text-sm text-muted">{tr('Loading…')}</p>;

  return (
    <div className="space-y-5">
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={uploadQr} />

      <Panel
        title={`${tr('Payments')}${data.pending ? ` (${data.pending} ${tr('waiting')})` : ''}`}
        action={
          <div role="tablist" className="flex gap-1 rounded-[10px] border border-line bg-soft p-1">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors ${filter === f.value ? 'bg-card text-ink shadow-card' : 'text-muted hover:text-ink'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        }
      >
        {data.requests.length === 0 ? (
          <p className="py-4 text-sm text-muted">{filter === 'pending' ? tr('No payments are waiting.') : tr('No payments yet.')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.requests.map((r) => (
              <RequestRow key={r.id} r={r} onReview={review} />
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title={tr('Payment methods')}
        action={
          <button type="button" onClick={() => setEditing({ type: 'method', item: EMPTY_METHOD })} className={SMALL}>
            <LuPlus className="h-4 w-4" aria-hidden="true" /> {tr('Add method')}
          </button>
        }
      >
        <p className="-mt-2 mb-4 text-sm text-muted">{tr('The bKash, Nagad, Rocket or bank details users pay to. Add a QR code so they can scan it.')}</p>
        {editing?.type === 'method' && !editing.item.id && <MethodForm initial={editing.item} onSave={saveMethod} onCancel={() => setEditing(null)} />}
        <ul className="divide-y divide-line">
          {data.methods.map((m) =>
            editing?.type === 'method' && editing.item.id === m.id ? (
              <li key={m.id} className="py-3">
                <MethodForm initial={m} onSave={saveMethod} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={m.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                {m.hasQr ? (
                  <img src={`/api/billing/qr/${m.id}?v=${m.qrFile}`} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-line bg-white object-contain p-1" />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-line text-center text-[11px] text-muted">
                    {tr('No QR')}
                  </span>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex items-center gap-2 font-medium text-ink">
                    <span className="h-2 w-2 rounded-full" style={{ background: KIND[m.kind]?.dot }} aria-hidden="true" />
                    {m.label || KIND[m.kind]?.label}
                    {!m.enabled && <span className="text-xs font-normal text-muted">· {tr('hidden')}</span>}
                  </p>
                  <p className="mt-0.5 font-mono text-muted">{m.accountNumber}</p>
                  <p className="text-xs text-muted">{[TYPES.find((t) => t.value === m.accountType)?.label, m.accountName].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      fileFor.current = m.id;
                      fileInput.current?.click();
                    }}
                    className={SMALL}
                  >
                    <LuUpload className="h-4 w-4" aria-hidden="true" /> {m.hasQr ? tr('Change QR') : tr('Upload QR')}
                  </button>
                  <button type="button" onClick={() => setEditing({ type: 'method', item: m })} className={SMALL} aria-label={tr('Edit')}>
                    <LuPencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => window.confirm(tr('Delete this payment method?')) && run(() => api.delete(`/admin/billing/methods/${m.id}`), tr('Payment method deleted'))}
                    className={SMALL}
                    aria-label={tr('Delete')}
                  >
                    <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            )
          )}
          {data.methods.length === 0 && editing?.type !== 'method' && <p className="py-4 text-sm text-muted">{tr('No payment methods yet.')}</p>}
        </ul>
      </Panel>

      <Panel
        title={tr('Credit packages')}
        action={
          <button type="button" onClick={() => setEditing({ type: 'package', item: { points: 10000, label: '' } })} className={SMALL}>
            <LuPlus className="h-4 w-4" aria-hidden="true" /> {tr('Add package')}
          </button>
        }
      >
        <p className="-mt-2 mb-4 text-sm text-muted">
          {data.pricing
            ? tr('What users can buy. Price = points × ৳{rate} per 10,000 + {margin}% margin + {vat}% VAT, rounded up to the taka.', {
                rate: data.pricing.takaPerUsd,
                margin: Math.round(data.pricing.margin * 100),
                vat: Math.round(data.pricing.vat * 100)
              })
            : tr('What users can buy.')}
        </p>
        {editing?.type === 'package' && !editing.item.id && <PackageForm initial={editing.item} pricing={data.pricing} onSave={savePackage} onCancel={() => setEditing(null)} />}
        <ul className="divide-y divide-line">
          {data.packages.map((p) =>
            editing?.type === 'package' && editing.item.id === p.id ? (
              <li key={p.id} className="py-3">
                <PackageForm initial={p} pricing={data.pricing} onSave={savePackage} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={p.id} className="flex items-center gap-3 py-3 text-sm">
                <span className="w-32 font-medium tabular-nums text-ink">{pts(p.points)}</span>
                <span className="tabular-nums text-ink">{taka(p.priceBdt)}</span>
                <span className="flex-1 text-muted">{p.label}</span>
                <button type="button" onClick={() => setEditing({ type: 'package', item: p })} className={SMALL} aria-label={tr('Edit')}>
                  <LuPencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => window.confirm(tr('Delete this package?')) && run(() => api.delete(`/admin/billing/packages/${p.id}`), tr('Package deleted'))}
                  className={SMALL}
                  aria-label={tr('Delete')}
                >
                  <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            )
          )}
          {data.packages.length === 0 && editing?.type !== 'package' && <p className="py-4 text-sm text-muted">{tr('No packages yet.')}</p>}
        </ul>
      </Panel>
    </div>
  );
}
