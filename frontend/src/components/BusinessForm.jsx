import { useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { SHOP_CURRENCIES } from '../lib/account.js';

export const CATEGORIES = [
  ['shop', tr('Shop')],
  ['restaurant', tr('Restaurant')],
  ['agency', tr('Agency')],
  ['freelancer', tr('Freelancer')],
  ['education', tr('Education')],
  ['health', tr('Health')],
  ['beauty', tr('Beauty & salon')],
  ['services', tr('Services')],
  ['ecommerce', tr('Online shop')],
  ['organization', tr('Organization')],
  ['clothing', tr('Clothing & fashion')],
  ['electronics', tr('Electronics')],
  ['grocery', tr('Grocery & food')],
  ['pharmacy', tr('Pharmacy')],
  ['furniture', tr('Furniture & home')],
  ['travel', tr('Travel')],
  ['realestate', tr('Real estate')],
  ['it', tr('IT & software')],
  ['automobile', tr('Automobile')],
  ['manufacturing', tr('Manufacturing')],
  ['other', tr('Other')]
];

const DAYS = [
  ['Sat', tr('Sat')], ['Sun', tr('Sun')], ['Mon', tr('Mon')], ['Tue', tr('Tue')],
  ['Wed', tr('Wed')], ['Thu', tr('Thu')], ['Fri', tr('Fri')]
];

const EMPTY = {
  name: '', category: 'shop', description: '', website: '', email: '', phone: '', address: '',
  workingDays: ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'], openTime: '09:00', closeTime: '18:00',
  timezone: 'Asia/Dhaka', logoUrl: '', currency: 'BDT', slug: ''
};

const timezones = () => {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['Asia/Dhaka'];
  }
};

function Field({ label, wide, children }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      {children}
    </label>
  );
}

export default function BusinessForm({ business, onSaved, submitLabel = tr('Save business profile') }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...(business || {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleDay = (day) =>
    setForm((f) => ({ ...f, workingDays: f.workingDays.includes(day) ? f.workingDays.filter((d) => d !== day) : [...f.workingDays, day] }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.put('/account/business', form);
      setForm({ ...EMPTY, ...data.business });
      onSaved?.(data.business);
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Could not save. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const input = (key, props = {}) => <input value={form[key]} onChange={set(key)} className="input" {...props} />;

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <Field label={tr('Business name')}>{input('name', { maxLength: 80 })}</Field>
      <Field label={tr('Category')}>
        <select value={form.category} onChange={set('category')} className="input">
          {CATEGORIES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </Field>
      <Field label={tr('Currency')}>
        <select value={form.currency} onChange={set('currency')} className="input">
          {Object.entries(SHOP_CURRENCIES).map(([code, symbol]) => (
            <option key={code} value={code}>{code} ({symbol.trim()})</option>
          ))}
        </select>
      </Field>
      <Field label={tr('Chat page link (optional)')}>
        {input('slug', { maxLength: 40, placeholder: 'my-shop', autoCapitalize: 'off', spellCheck: false })}
        <span className="mt-1 block break-all text-xs text-muted">
          {form.slug ? `${window.location.origin}/c/${form.slug}` : tr('A page of your own where customers can chat.')} {tr('Turn on the Website Widget below for the chat to work.')}
        </span>
      </Field>
      <Field label={tr('Description')} wide>
        <textarea value={form.description} onChange={set('description')} rows={3} maxLength={600} className="input resize-y" />
      </Field>
      <Field label={tr('Business email')}>{input('email', { type: 'email', maxLength: 120 })}</Field>
      <Field label={tr('Contact number')}>{input('phone', { type: 'tel', maxLength: 30 })}</Field>
      <Field label={tr('Website (optional)')}>{input('website', { maxLength: 200 })}</Field>
      <Field label={tr('Logo link (optional)')}>{input('logoUrl', { maxLength: 500, placeholder: 'https://' })}</Field>
      <Field label={tr('Address (optional)')} wide>{input('address', { maxLength: 200 })}</Field>
      <div className="sm:col-span-2">
        <span className="mb-1 block text-xs font-semibold text-muted">{tr('Working days')}</span>
        <div className="flex flex-wrap gap-2">
          {DAYS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={form.workingDays.includes(value)}
              onClick={() => toggleDay(value)}
              className={`min-h-[40px] rounded-full border px-4 text-sm font-semibold ${form.workingDays.includes(value) ? 'border-saffron bg-saffron/10 text-ink' : 'border-line text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Field label={tr('Opens at')}>{input('openTime', { type: 'time' })}</Field>
      <Field label={tr('Closes at')}>{input('closeTime', { type: 'time' })}</Field>
      <Field label={tr('Business timezone')} wide>
        <select value={form.timezone} onChange={set('timezone')} className="input">
          {[...new Set([form.timezone, ...timezones()])].map((tz) => (
            <option key={tz} value={tz}>{tz}</option>
          ))}
        </select>
      </Field>
      <p className="text-xs text-muted sm:col-span-2">{tr('Add products, services, prices and common questions under Profile → Information to share.')}</p>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300 sm:col-span-2">{error}</p>}
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy || !form.name.trim()} className="btn-primary px-6">{busy ? tr('Please wait…') : submitLabel}</button>
      </div>
    </form>
  );
}
