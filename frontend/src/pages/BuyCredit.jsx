import { useCallback, useEffect, useState } from 'react';
import { LuCheck, LuCopy, LuLoaderCircle, LuClock, LuCircleCheck, LuCircleX, LuMaximize2, LuX } from 'react-icons/lu';
import api from '../lib/api.js';
import { setAccount, useAccount, formatUsd } from '../lib/account.js';
import { tr, dateLocale } from '../lib/i18n.js';

// Buy credit with bKash, Nagad, Rocket or a bank transfer. The user pays the
// number shown, then sends the transaction ID; a super admin checks it and
// approves, which adds the credit (backend/billing.js).

// Each wallet's own colour, used only for its small dot.
const KIND = {
  banglaqr: { name: 'Bangla QR', dot: '#C62828' },
  bkash: { name: 'bKash', dot: '#E2136E' },
  nagad: { name: 'Nagad', dot: '#F6921E' },
  rocket: { name: 'Rocket', dot: '#8C3494' },
  bank: { name: tr('Bank transfer'), dot: 'rgb(var(--muted))' }
};

const HOW_TO_PAY = {
  merchant: tr('Use “Payment” in your app and pay to this merchant number.'),
  personal: tr('Use “Send Money” in your app to this number.'),
  agent: tr('Use “Cash Out” in your app to this agent number.'),
  bank: tr('Transfer the amount to this bank account.')
};

const STATUS = {
  pending: { label: tr('Waiting for approval'), icon: LuClock, className: 'text-amber-700 dark:text-amber-300' },
  approved: { label: tr('Approved'), icon: LuCircleCheck, className: 'text-emerald-700 dark:text-emerald-300' },
  rejected: { label: tr('Rejected'), icon: LuCircleX, className: 'text-red-700 dark:text-red-300' }
};

const taka = (n, decimals = 0) =>
  `৳${Number(n).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const points = (n) => Number(n).toLocaleString('en-IN');
// A text reply costs about 3 points (see Landing pricing).
const replies = (pts) => Math.round(pts / 3 / 100) * 100;

function CopyButton({ value }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      // Clipboard blocked: the number is still on screen to copy by hand.
    }
  };
  return (
    <button type="button" onClick={copy} className="btn-secondary min-h-[36px] px-3 text-xs sm:min-h-[36px]" aria-label={tr('Copy number')}>
      {done ? <LuCheck className="h-4 w-4" aria-hidden="true" /> : <LuCopy className="h-4 w-4" aria-hidden="true" />}
      {done ? tr('Copied') : tr('Copy')}
    </button>
  );
}

function Step({ n, title, children }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="flex items-center gap-3 text-base font-semibold text-brand">
        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-soft text-sm tabular-nums text-ink">{n}</span>
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

// A QR shown edge to edge on a black screen, as big and bright as the phone
// allows, so another phone's camera reads it at once. Tap anywhere or press
// Esc to close.
function FullscreenImage({ image, onClose }) {
  useEffect(() => {
    if (!image) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [image, onClose]);

  if (!image) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.alt}
      onClick={onClose}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={tr('Close')}
        className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
      >
        <LuX className="h-6 w-6" aria-hidden="true" />
      </button>
      <img src={image.src} alt={image.alt} className={`max-h-full max-w-full object-contain ${image.padded ? 'rounded-2xl bg-white p-6' : 'rounded-xl'}`} />
      <p className="mt-3 text-center text-sm text-white/70">{tr('Tap anywhere to close')}</p>
    </div>
  );
}

function ZoomHint() {
  return (
    <span className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white">
      <LuMaximize2 className="h-3.5 w-3.5" aria-hidden="true" />
      {tr('Full screen')}
    </span>
  );
}

export default function BuyCredit() {
  const [zoomed, setZoomed] = useState(null);
  const closeZoom = useCallback(() => setZoomed(null), []);
  const { user } = useAccount();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [packageId, setPackageId] = useState(null);
  const [methodId, setMethodId] = useState(null);
  const [sender, setSender] = useState('');
  const [trxId, setTrxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);

  const load = () =>
    api
      .get('/billing')
      .then(({ data: d }) => {
        setData(d);
        setPackageId((id) => id ?? d.packages[0]?.id ?? null);
        setMethodId((id) => id ?? d.methods[0]?.id ?? null);
      })
      .catch(() => setLoadError(tr('Could not load payment options. Try again.')));

  useEffect(() => {
    load();
    // Refresh the balance once an approval lands.
    const timer = setInterval(() => {
      load();
      api.get('/auth/me').then(({ data: me }) => me.authenticated && setAccount(me)).catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const pkg = data?.packages.find((p) => p.id === packageId);
  const method = data?.methods.find((m) => m.id === methodId);
  const isBank = method?.kind === 'bank';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { data: res } = await api.post('/billing/requests', { packageId, methodId, sender, trxId });
      setSent(res.request);
      setSender('');
      setTrxId('');
      load();
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <FullscreenImage image={zoomed} onClose={closeZoom} />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="page-title">{tr('Buy credit')}</h1>
          <p className="mt-2 max-w-xl text-muted">
            {tr('Pay in taka with Bangla QR, bKash, Nagad, Rocket or your bank. Points are added as soon as we confirm your payment.')}
          </p>
        </div>
        {user && (
          <div className="rounded-2xl border border-line bg-card px-5 py-3">
            <p className="text-sm text-muted">{tr('Points left')}</p>
            <p className="mt-0.5 text-[28px] font-medium leading-none tabular-nums text-ink">{formatUsd(user.balance)}</p>
          </div>
        )}
      </header>

      {loadError && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{loadError}</p>}
      {!data && !loadError && <p className="text-sm text-muted">{tr('Loading…')}</p>}

      {data && (data.packages.length === 0 || data.methods.length === 0) && (
        <div className="card p-6">
          <p className="font-medium text-ink">{tr('Buying credit is not open yet')}</p>
          <p className="mt-1 text-sm text-muted">{tr('The admin has not set up payment options. Please contact the admin to add credit.')}</p>
        </div>
      )}

      {data && data.packages.length > 0 && data.methods.length > 0 && (
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Step n={1} title={tr('Choose an amount')}>
              <div role="radiogroup" aria-label={tr('Choose an amount')} className="grid gap-3 sm:grid-cols-3">
                {data.packages.map((p) => {
                  const active = p.id === packageId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPackageId(p.id)}
                      className={`rounded-xl border p-4 text-left transition-colors ${
                        active ? 'border-saffron bg-saffron/10' : 'border-line bg-card hover:bg-soft'
                      }`}
                    >
                      <span className="block text-sm text-muted">{p.label || tr('Points')}</span>
                      <span className="mt-1 block text-2xl font-medium tabular-nums text-ink">
                        {points(p.points)} <span className="text-sm font-normal text-muted">{tr('points')}</span>
                      </span>
                      <span className="mt-2 block text-sm font-medium tabular-nums text-ink">{taka(p.priceBdt)}</span>
                      <span className="block text-xs tabular-nums text-muted">
                        ≈ {replies(p.points).toLocaleString('en-IN')} {tr('replies')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Step>

            <Step n={2} title={tr('Pay')}>
              <div role="tablist" aria-label={tr('Payment method')} className="flex flex-wrap gap-2">
                {data.methods.map((m) => {
                  const active = m.id === methodId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMethodId(m.id)}
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-3 text-sm font-medium transition-colors ${
                        active ? 'border-ink/30 bg-soft text-ink' : 'border-line bg-card text-muted hover:text-ink'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: KIND[m.kind]?.dot }} aria-hidden="true" />
                      {m.label || KIND[m.kind]?.name}
                    </button>
                  );
                })}
              </div>

              {method && pkg && (
                <div role="tabpanel" className="mt-5 grid gap-5 sm:grid-cols-[1fr_auto]">
                  <dl className="space-y-4 text-sm">
                    <div>
                      <dt className="text-muted">{tr('Amount to send')}</dt>
                      <dd className="mt-1 text-2xl font-medium tabular-nums text-ink">{taka(pkg.priceBdt)}</dd>
                      <dd className="mt-2 rounded-lg border border-line bg-soft px-3 py-2 text-xs tabular-nums text-muted">
                        <span className="flex justify-between gap-4">
                          <span>
                            {points(pkg.points)} {tr('points')}
                          </span>
                          <span>{taka(pkg.price.subtotal, 2)}</span>
                        </span>
                        <span className="flex justify-between gap-4">
                          <span>{tr('VAT {rate}%', { rate: Math.round((data.pricing?.vat ?? 0.15) * 100) })}</span>
                          <span>{taka(pkg.price.vat, 2)}</span>
                        </span>
                        <span className="mt-1 flex justify-between gap-4 border-t border-line pt-1 font-medium text-ink">
                          <span>{tr('Total, rounded up to the taka')}</span>
                          <span>{taka(pkg.priceBdt)}</span>
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">{isBank ? tr('Account number') : tr('Number')}</dt>
                      <dd className="mt-1 flex flex-wrap items-center gap-3">
                        <span className="font-mono text-lg tabular-nums text-ink">{method.accountNumber}</span>
                        <CopyButton value={method.accountNumber} />
                      </dd>
                    </div>
                    {method.accountName && (
                      <div>
                        <dt className="text-muted">{tr('Account name')}</dt>
                        <dd className="mt-1 text-ink">{method.accountName}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-muted">{tr('How to pay')}</dt>
                      <dd className="mt-1 text-ink">{HOW_TO_PAY[method.accountType] || HOW_TO_PAY.personal}</dd>
                      {method.instructions && <dd className="mt-1 whitespace-pre-line text-muted">{method.instructions}</dd>}
                    </div>
                  </dl>
                  {method.kind === 'banglaqr' ? (
                    <figure className="self-start sm:w-56">
                      <button
                        type="button"
                        onClick={() =>
                          setZoomed({
                            src: '/payment/banglaqr-pay.jpg',
                            alt: tr('Bangla QR to pay Bornosoft, number {number}', { number: method.accountNumber })
                          })
                        }
                        aria-label={tr('Show the Bangla QR full screen')}
                        className="relative block w-full rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <img
                          src="/payment/banglaqr-pay.jpg"
                          alt={tr('Bangla QR to pay Bornosoft, number {number}', { number: method.accountNumber })}
                          width="640"
                          height="974"
                          className="w-full rounded-xl border border-line"
                        />
                        <ZoomHint />
                      </button>
                      <figcaption className="mt-2 text-center text-xs text-muted">{tr('Scan with any app: bKash, Nagad, Rocket, Cellfin or your bank')}</figcaption>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomed({
                            src: '/payment/banglaqr-pay.jpg',
                            alt: tr('Bangla QR to pay Bornosoft, number {number}', { number: method.accountNumber })
                          })
                        }
                        className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-line text-sm font-semibold text-ink hover:border-accent/50"
                      >
                        <LuMaximize2 className="h-4 w-4" aria-hidden="true" /> {tr('Show QR full screen')}
                      </button>
                    </figure>
                  ) : method.hasQr && (
                    <figure className="self-start rounded-xl border border-line bg-white p-3">
                      <button
                        type="button"
                        onClick={() =>
                          setZoomed({
                            src: `/api/billing/qr/${method.id}`,
                            alt: tr('QR code to pay with {name}', { name: method.label || KIND[method.kind]?.name }),
                            padded: true
                          })
                        }
                        aria-label={tr('Show the QR full screen')}
                        className="relative block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <img
                          src={`/api/billing/qr/${method.id}`}
                          alt={tr('QR code to pay with {name}', { name: method.label || KIND[method.kind]?.name })}
                          width="176"
                          height="176"
                          className="h-44 w-44 object-contain"
                        />
                        <ZoomHint />
                      </button>
                      <figcaption className="mt-2 text-center text-xs text-neutral-600">{tr('Scan to pay')}</figcaption>
                    </figure>
                  )}
                </div>
              )}
              {method?.kind === 'banglaqr' && (
                <details className="group mt-5 rounded-xl border border-line">
                  <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-4 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
                    {tr('How to pay with Bangla QR, and which apps work')}
                    <span className="text-muted transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
                  </summary>
                  <div className="border-t border-line p-4">
                    <img
                      src="/payment/banglaqr-apps.jpg"
                      alt={tr('Open your app, tap QR scan, scan the code, enter the amount and your PIN. Works with Nagad, bKash, Rocket, Dutch-Bangla, Islami Bank Cellfin and other bank apps.')}
                      width="640"
                      height="974"
                      loading="lazy"
                      className="mx-auto w-full max-w-sm rounded-lg"
                    />
                  </div>
                </details>
              )}
            </Step>

            <Step n={3} title={tr('Send us the transaction ID')}>
              {sent ? (
                <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200">
                  <p className="font-medium">{tr('Payment sent for approval')}</p>
                  <p className="mt-1">
                    {tr('We will check transaction {id} and add {credit} to your account. This usually takes a few hours.', {
                      id: sent.trxId,
                      credit: `${points(sent.points)} ${tr('points')}`
                    })}
                  </p>
                  <button type="button" onClick={() => setSent(null)} className="mt-3 font-medium underline underline-offset-4">
                    {tr('Make another payment')}
                  </button>
                </div>
              ) : (
                <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
                  <div>
                    <label htmlFor="sender" className="label">
                      {isBank ? tr('Paid from (account name or number)') : tr('Your number you paid from')}
                    </label>
                    <input
                      id="sender"
                      value={sender}
                      onChange={(e) => setSender(e.target.value)}
                      inputMode={isBank ? 'text' : 'tel'}
                      autoComplete={isBank ? 'off' : 'tel'}
                      placeholder={isBank ? '' : '01XXXXXXXXX'}
                      className="input h-11"
                      maxLength={80}
                    />
                  </div>
                  <div>
                    <label htmlFor="trx" className="label">
                      {tr('Transaction ID (TrxID)')}
                    </label>
                    <input
                      id="trx"
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder="9AB3CD7XYZ"
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      className="input h-11 font-mono uppercase"
                      maxLength={40}
                    />
                    <p className="mt-1.5 text-xs text-muted">{tr('You find it in the payment SMS or in your app’s history.')}</p>
                  </div>
                  {error && (
                    <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300 sm:col-span-2">
                      {error}
                    </p>
                  )}
                  <div className="sm:col-span-2">
                    <button type="submit" disabled={busy || !sender.trim() || !trxId.trim()} className="btn-primary h-11 w-full sm:w-auto">
                      {busy && <LuLoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      {tr('Submit payment')} · {pkg ? taka(pkg.priceBdt) : ''}
                    </button>
                  </div>
                </form>
              )}
            </Step>
          </div>

          <aside className="card p-5 lg:sticky lg:top-6">
            <h2 className="section-title">{tr('Your payments')}</h2>
            {data.requests.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{tr('No payments yet.')}</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {data.requests.map((r) => {
                  const s = STATUS[r.status] || STATUS.pending;
                  return (
                    <li key={r.id} className="py-3 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-medium tabular-nums text-ink">
                          {points(r.points)} {tr('points')} · {taka(r.priceBdt)}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-xs ${s.className}`}>
                          <s.icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {s.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {r.methodLabel} · <span className="font-mono">{r.trxId}</span> ·{' '}
                        {new Date(`${r.createdAt.replace(' ', 'T')}Z`).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' })}
                      </p>
                      {r.status === 'rejected' && r.adminNote && <p className="mt-1 text-xs text-red-700 dark:text-red-300">{r.adminNote}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
