import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LuCheck, LuEye, LuEyeOff, LuLoaderCircle, LuArrowLeft } from 'react-icons/lu';
import Logo, { Brand } from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import { MadeBy } from '../components/Footer.jsx';
import useAuth from '../hooks/useAuth.js';
import AccountTypeChoice from '../components/AccountTypeChoice.jsx';
import GoogleButton from '../components/GoogleButton.jsx';
import { googleError, googleUrl } from '../lib/google.js';
import { tr } from '../lib/i18n.js';

const PERKS = [tr('Replies 24/7'), tr('Bangla, Banglish & English'), tr('Understands photos'), tr('Voice notes')];

export default function Login() {
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(searchParams.get('mode') === 'signup' ? 'signup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(() => googleError(searchParams.get('error')));
  const [accountType, setAccountType] = useState('personal');
  const [loading, setLoading] = useState(false);
  const { authenticated, signupEnabled, googleEnabled, login, signup } = useAuth();
  const navigate = useNavigate();
  const isSignup = mode === 'signup';

  useEffect(() => {
    if (authenticated) navigate('/dashboard', { replace: true });
  }, [authenticated, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Say what is missing and put the cursor there, instead of a silent grey button.
    const missing = !email.trim() ? ['email', tr('Enter your email.')] : !password ? ['password', tr('Enter your password.')] : null;
    if (missing) {
      setError(missing[1]);
      document.getElementById(missing[0])?.focus();
      return;
    }
    setError('');
    setLoading(true);
    try {
      if (isSignup) await signup(name, email, password, accountType);
      else await login(email, password);
      navigate('/dashboard');
    } catch (err) {
      setError(tr(err.response?.data?.error || 'Something went wrong. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(isSignup ? 'login' : 'signup');
    setError('');
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      {/* Brand panel (desktop) */}
      <aside
        className="relative hidden overflow-hidden p-12 text-white dark:border-r dark:border-line lg:flex lg:flex-col"
        style={{ background: 'linear-gradient(180deg, rgb(var(--band-from)), rgb(var(--band-to)))' }}
      >
        <Link to="/" className="relative flex items-center gap-2.5 self-start rounded-xl">
          <Logo size={40} />
          <span className="font-display text-xl font-medium tracking-tight">Sheuli</span>
        </Link>
        <div className="relative my-auto max-w-md">
          <Logo size={64} />
          <h2 className="mt-8 font-display text-4xl font-medium leading-tight tracking-tight">
            {tr('Your WhatsApp replies itself — warmly, in your style.')}
          </h2>
          <ul className="mt-8 grid grid-cols-2 gap-3 text-sm">
            {PERKS.map((p) => (
              <li key={p} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-white/90">
                <LuCheck className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} Sheuli · Bornosoft</p>
      </aside>

      {/* Form */}
      <main className="relative flex flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between gap-2">
          <Link to="/" className="btn-ghost -ml-3 px-3">
            <LuArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{tr('Back to home')}</span>
          </Link>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <Link to="/" aria-label={tr('Back to home')} className="mb-8 self-start rounded-xl lg:hidden">
            <Brand size={44} tagline={tr('A product of Bornosoft')} />
          </Link>

          <h1 className="font-display text-3xl font-medium tracking-tight text-brand">
            {isSignup ? tr('Create your account') : tr('Log in')}
          </h1>
          <p className="mt-2 text-sm text-muted">{tr('Your WhatsApp AI helper — replies for you, 24/7.')}</p>

          {isSignup && (
            <p className="eyebrow mt-4 self-start">
              <LuCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {tr('10,000 free points to start — no card needed.')}
            </p>
          )}

          {isSignup && (
            <div className="mt-6">
              <AccountTypeChoice value={accountType} onChange={setAccountType} />
            </div>
          )}
          {googleEnabled && (
            <div className="mt-6 space-y-4">
              <GoogleButton href={googleUrl(isSignup ? 'signup' : 'login', isSignup ? accountType : undefined)}>
                {tr('Continue with Google')}
              </GoogleButton>
              <p className="flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
                {tr('or use email')}
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {isSignup && (
              <div>
                <label htmlFor="name" className="label">
                  {tr('Name')}
                </label>
                <input
                  id="name"
                  autoComplete="name"
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                  className="input h-12"
                  placeholder={tr('Your name')}
                />
              </div>
            )}

            <div>
              <label htmlFor="email" className="label">
                {tr('Email')}
              </label>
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

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="password" className="label">
                  {tr('Password')}
                </label>
                {!isSignup && (
                  <Link to="/forgot-password" className="text-xs font-semibold text-accent-strong hover:underline">
                    {tr('Forgot password?')}
                  </Link>
                )}
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input h-12 pr-12"
                  placeholder={isSignup ? tr('At least 8 characters') : '••••••••'}
                  aria-invalid={Boolean(error) || undefined}
                  aria-describedby={error ? 'auth-error' : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? tr('Hide password') : tr('Show password')}
                  className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
                >
                  {showPassword ? <LuEyeOff className="h-5 w-5" aria-hidden="true" /> : <LuEye className="h-5 w-5" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {error && (
              <p id="auth-error" role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {error}
              </p>
            )}

            <button type="submit" disabled={loading} aria-busy={loading || undefined} className="btn-primary h-12 w-full text-base">
              {loading && <LuLoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {loading ? tr('Please wait…') : isSignup ? tr('Create account') : tr('Log in')}
            </button>

            {isSignup && (
              <p className="text-center text-xs leading-5 text-muted">
                {tr('By creating an account you agree to these:')}{' '}
                <Link to="/terms" className="underline underline-offset-2 hover:text-ink">{tr('Terms & Conditions')}</Link>,{' '}
                <Link to="/privacy" className="underline underline-offset-2 hover:text-ink">{tr('Privacy Policy')}</Link>,{' '}
                <Link to="/acceptable-use" className="underline underline-offset-2 hover:text-ink">{tr('Acceptable Use Policy')}</Link>
              </p>
            )}

            {(signupEnabled || isSignup) && (
              <p className="text-center text-sm text-muted">
                {isSignup ? tr('Already have an account?') : tr('New here?')}{' '}
                <button type="button" onClick={switchMode} className="inline-flex min-h-[44px] items-center font-semibold text-accent-strong hover:underline">
                  {isSignup ? tr('Log in') : tr('Create an account')}
                </button>
              </p>
            )}
          </form>
        </div>

        <div className="flex justify-center">
          <MadeBy className="text-xs" />
        </div>
      </main>
    </div>
  );
}
