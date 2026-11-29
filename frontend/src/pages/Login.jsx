import { useAssistantName } from '../lib/identity.js';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import useAuth from '../hooks/useAuth.js';

const INPUT =
  'w-full rounded-xl border border-line bg-soft px-4 py-2.5 text-ink outline-none ring-accent/50 transition focus:ring-2';

export default function Login() {
  const assistant = useAssistantName();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(searchParams.get('mode') === 'signup' ? 'signup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { authenticated, signupEnabled, login, signup } = useAuth();
  const navigate = useNavigate();
  const isSignup = mode === 'signup';

  useEffect(() => {
    if (authenticated) navigate('/', { replace: true });
  }, [authenticated, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isSignup) await signup(name, email, password);
      else await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(isSignup ? 'login' : 'signup');
    setError('');
  };

  return (
    <div className="hero relative flex min-h-screen items-center justify-center rounded-none border-0 px-4 py-10">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Link to="/" aria-label="Back to home">
            <Logo size={64} animated />
          </Link>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-brand">{assistant}</h1>
            <p className="mt-1 text-sm text-muted">Your WhatsApp AI helper — replies for you, 24/7.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-line bg-card p-6 shadow-glow-sm shadow-card">
          <h2 className="text-lg font-bold text-ink">{isSignup ? 'Create your account' : 'Log in'}</h2>
          {isSignup && (
            <p className="-mt-2 rounded-xl bg-accent/10 px-3 py-2 text-xs font-semibold text-accent-strong">
              Free $1 credit to start — no card needed.
            </p>
          )}

          {isSignup && (
            <div>
              <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-muted">
                Name
              </label>
              <input id="name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={INPUT} placeholder="Your name" />
            </div>
          )}

          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-muted">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT}
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-muted">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={INPUT}
              placeholder={isSignup ? 'At least 6 characters' : '••••••••'}
            />
          </div>

          {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

          <button
            type="submit"
            disabled={loading || !email || !password}
            className="w-full rounded-xl bg-accent px-4 py-2.5 font-semibold text-white shadow-glow transition-all hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
          </button>

          {(signupEnabled || isSignup) && (
            <p className="text-center text-sm text-muted">
              {isSignup ? 'Already have an account?' : 'New here?'}{' '}
              <button type="button" onClick={switchMode} className="font-semibold text-accent-strong hover:underline">
                {isSignup ? 'Log in' : 'Create an account'}
              </button>
            </p>
          )}
        </form>

        <p className="mt-6 text-center text-sm">
          <Link to="/" className="font-semibold text-muted hover:text-ink">
            ← Back to home
          </Link>
        </p>
      </div>
    </div>
  );
}
