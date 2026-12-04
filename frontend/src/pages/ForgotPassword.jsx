import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LuLoaderCircle, LuMailCheck } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr, language } from '../lib/i18n.js';
import AuthShell, { FormError, FormDone } from '../components/AuthShell.jsx';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    api
      .get('/auth/password-options')
      .then(({ data }) => setAvailable(Boolean(data.emailEnabled)))
      .catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim()) {
      setError(tr('Enter your email.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/forgot', { email, lang: language });
      setSent(true);
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={tr('Forgot your password?')} intro={tr('Enter the email of your account. We will send a link to set a new password.')}>
      {!available ? (
        <FormDone>{tr('Password reset by email is not available yet. Message us on WhatsApp or email and we will send you a reset link.')}</FormDone>
      ) : sent ? (
        <div className="space-y-4">
          <FormDone>
            <span className="flex items-start gap-2">
              <LuMailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {tr('If an account uses {email}, a reset link is on its way. It works for 1 hour. Check the spam folder too.', { email: email.trim() })}
            </span>
          </FormDone>
          <Link to="/login" className="btn-secondary h-12 w-full">{tr('Back to log in')}</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="label">{tr('Email')}</label>
            <input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input h-12"
              placeholder="you@example.com"
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? 'auth-error' : undefined}
            />
          </div>
          <FormError>{error}</FormError>
          <button type="submit" disabled={busy} aria-busy={busy || undefined} className="btn-primary h-12 w-full text-base">
            {busy && <LuLoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? tr('Please wait…') : tr('Send reset link')}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
