import { LuHouse, LuMessageCircle, LuUsers, LuSettings, LuScrollText, LuUserRound, LuWallet, LuTriangleAlert, LuLogOut } from 'react-icons/lu';
import { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import Logo from './Logo.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import LanguageToggle from './LanguageToggle.jsx';
import useAuth from '../hooks/useAuth.js';
import getSocket, { closeSocket } from '../lib/socket.js';
import { setAssistantName, useAssistantName } from '../lib/identity.js';
import api from '../lib/api.js';
import { setAccount, useAccount, formatUsd, isSuperAdmin } from '../lib/account.js';
import { tr } from '../lib/i18n.js';

const NAV_ITEMS = [
  { to: '/', label: tr('Overview'), short: tr('Home'), icon: LuHouse, end: true },
  { to: '/messages', label: tr('Live Messages'), short: tr('Chats'), icon: LuMessageCircle },
  { to: '/contacts', label: tr('Contacts'), short: tr('Contacts'), icon: LuUsers },
  { to: '/profile', label: tr('Profile'), short: tr('Profile'), icon: LuUserRound },
  { to: '/settings', label: tr('Settings'), short: tr('Settings'), icon: LuSettings },
  { to: '/logs', label: tr('Logs'), short: tr('Logs'), icon: LuScrollText }
];

// FIX 5: small live indicator for the dashboard's own WebSocket connection —
// green when the socket.io connection to the server is up, red when it's
// down/reconnecting, independent of whether WhatsApp itself is connected.
function SocketStatusDot() {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    setConnected(socket.connected);

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  return (
    <span
      className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-red-500'}`}
      title={connected ? tr('Live connection active') : tr('Live connection lost — reconnecting…')}
    />
  );
}

export default function Layout({ children }) {
  const assistant = useAssistantName();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { user, bot } = useAccount();
  // A super admin has a single dashboard and no assistant: no menu, no live
  // connection, no credit.
  const admin = isSuperAdmin(user);
  const navItems = admin ? [] : NAV_ITEMS;

  // Keep the credit balance and bot state fresh.
  useEffect(() => {
    const refresh = () =>
      api
        .get('/auth/me')
        .then(({ data }) => data.authenticated && setAccount(data))
        .catch(() => {});
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (admin) {
      closeSocket();
      return undefined;
    }
    const socket = getSocket();
    const onSettings = (settings) => setAssistantName(settings.assistantName);
    socket.on('settings:updated', onSettings);
    return () => socket.off('settings:updated', onSettings);
  }, [admin]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Logo size={36} />
            <div>
              <div className="flex items-center gap-1.5">
                <p className="whitespace-nowrap text-lg font-extrabold leading-none tracking-tight text-brand">
                  {admin ? 'AI HELPER' : assistant}
                </p>
                {!admin && <SocketStatusDot />}
              </div>
              <p className={`mt-1 text-[11px] leading-none text-muted ${admin ? '' : 'hidden xl:block'}`}>
                {admin ? tr('Super admin') : tr('Your WhatsApp AI helper.')}
              </p>
            </div>
          </div>

          <nav className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold transition lg:px-4 ${
                    isActive ? 'bg-accent/10 text-accent-strong' : 'text-muted hover:bg-soft hover:text-ink'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {user && !admin && (
              <NavLink
                to="/profile"
                title={tr('Credit left')}
                className={`hidden h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-bold min-[480px]:flex ${
                  user.balance <= 0 ? 'border-red-500/40 text-red-600 dark:text-red-300' : 'border-line text-ink'
                }`}
              >
                <LuWallet className="h-4 w-4" aria-hidden="true" />
                {formatUsd(user.balance)}
              </NavLink>
            )}
            <LanguageToggle signedIn={Boolean(user) && !admin} />
            <ThemeToggle />
            <button
              onClick={handleLogout}
              aria-label={tr('Log out')}
              className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3 sm:px-4 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover"
            >
              <LuLogOut className="h-4 w-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">{tr('Log out')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Bottom padding keeps content clear of the phone tab bar. */}
      <main className="flex-1 px-4 pb-28 pt-5 sm:px-6 md:pt-8 lg:pb-12">
        <div className="mx-auto max-w-6xl">
          {user && !admin && user.balance <= 0 && (
            <div className="mb-5 flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
              <LuTriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p>
                <strong>{tr('Your credit is finished.')}</strong>{' '}{tr('Auto-replies are paused. Please contact the admin to add more credit.')}
              </p>
            </div>
          )}
          {bot?.error && (
            <div className="mb-5 rounded-2xl border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-yellow-800 dark:text-yellow-200">
              {bot.error}
            </div>
          )}
          {bot && bot.running && !bot.ready && !bot.error && (
            <div className="mb-5 animate-pulse rounded-2xl border border-line bg-soft p-4 text-sm text-muted">
              {tr('Your assistant is starting up… this takes a few seconds.')}
            </div>
          )}
          {children}
        </div>
      </main>

      {navItems.length > 0 && (
      <nav className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden" style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}>
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 py-2 text-[11px] font-semibold ${
                isActive ? 'text-accent-strong' : 'text-muted'
              }`
            }
          >
            <item.icon className="h-5 w-5" aria-hidden="true" />
            {item.short}
          </NavLink>
        ))}
      </nav>
      )}
    </div>
  );
}
