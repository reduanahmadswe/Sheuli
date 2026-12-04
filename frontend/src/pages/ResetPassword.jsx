import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LuEye, LuEyeOff, LuLoaderCircle } from 'react-icons/lu';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import AuthShell, { FormError, FormDone } from '../components/AuthShell.jsx';

const MIN = 8;

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState('checking'); // checking | valid | invalid | done
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setState('invalid');
      return;
    }
    api
      .get('/auth/reset/check', { params: { token } })
      .then(({ data }) => {
        setAccount(data.email || '');
        setState(data.valid ? 'valid' : 'invalid');
      })
      .catch(() => setState('invalid'));
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    if (password.length < MIN) return setError(tr('Password must be at least 8 characters.'));
    if (password !== again) return setError(tr('The two passwords are not the same.'));
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/reset', { token, password });
      setState('done');
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={tr('Set a new password')} intro={account ? tr('For {email}', { email: account }) : ''}>
      {state === 'checking' && <p className="animate-pulse text-sm text-muted">{tr('Loading…')}</p>}
      {state === 'invalid' && (
        <div className="space-y-4">
          <FormError>{tr('This link has expired or was already used. Ask for a new one.')}</FormError>
          <Link to="/forgot-password" className="btn-primary h-12 w-full">{tr('Send a new link')}</Link>
        </div>
      )}
      {state === 'done' && (
        <div className="space-y-4">
          <FormDone>{tr('Password changed. Every device that was logged in has been logged out. Log in with your new password.')}</FormDone>
          <Link to="/login" className="btn-primary h-12 w-full">{tr('Log in')}</Link>
        </div>
      )}
      {state === 'valid' && (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="new-password" className="label">{tr('New password')}</label>
            <div className="relative">
              <input
                id="new-password"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input h-12 pr-12"
                placeholder={tr('At least 8 characters')}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? tr('Hide password') : tr('Show password')}
                className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
              >
                {show ? <LuEyeOff className="h-5 w-5" aria-hidden="true" /> : <LuEye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="again" className="label">{tr('Type it again')}</label>
            <input id="again" type={show ? 'text' : 'password'} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="input h-12" />
          </div>
          <FormError>{error}</FormError>
          <button type="submit" disabled={busy} aria-busy={busy || undefined} className="btn-primary h-12 w-full text-base">
            {busy && <LuLoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? tr('Please wait…') : tr('Save new password')}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
