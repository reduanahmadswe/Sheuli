import {
  LuHouse,
  LuMessageCircle,
  LuUsers,
  LuSettings,
  LuWallet,
  LuTriangleAlert,
  LuLogOut,
  LuEllipsis,
  LuCalendarDays,
  LuPackage,
  LuShoppingBag,
  LuMail,
  LuMegaphone,
  LuX
} from 'react-icons/lu';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Logo from './Logo.jsx';
import SettingsTabs, { SETTINGS_PATHS } from './SettingsTabs.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import LanguageToggle from './LanguageToggle.jsx';
import { MadeBy } from './Footer.jsx';
import AccountNotices from './AccountNotices.jsx';
import useAuth from '../hooks/useAuth.js';
import getSocket, { closeSocket } from '../lib/socket.js';
import { setAssistantName, useAssistantName } from '../lib/identity.js';
import api from '../lib/api.js';
import { setAccount, useAccount, formatUsd, isSuperAdmin } from '../lib/account.js';
import { tr } from '../lib/i18n.js';

const NAV_ITEMS = [
  { to: '/dashboard', label: tr('Dashboard'), short: tr('Home'), icon: LuHouse, end: true },
  { to: '/messages', label: tr('Live Messages'), short: tr('Chats'), icon: LuMessageCircle },
  { to: '/contacts', label: tr('Contacts'), short: tr('Contacts'), icon: LuUsers },
  { to: '/calendar', label: tr('Calendar'), short: tr('Calendar'), icon: LuCalendarDays },
  // One entry for the account, connections, assistant, replies and logs pages.
  { to: '/account', label: tr('Settings'), short: tr('Settings'), icon: LuSettings, paths: SETTINGS_PATHS }
];
// All five fit the phone tab bar; buying credit sits in the "More" menu.
const TAB_ITEMS = NAV_ITEMS;
const MORE_ITEMS = [{ to: '/billing', label: tr('Buy credit'), icon: LuWallet }];
const BROADCAST_ITEM = { to: '/broadcast', label: tr('Broadcast'), short: tr('Broadcast'), icon: LuMegaphone };

// Shown to business accounts only.
const BUSINESS_ITEMS = [
  BROADCAST_ITEM,
  { to: '/email', label: tr('Email'), short: tr('Email'), icon: LuMail },
  { to: '/orders', label: tr('Orders'), short: tr('Orders'), icon: LuShoppingBag },
  { to: '/products', label: tr('Products'), short: tr('Products'), icon: LuPackage }
];

// "Settings" stays highlighted on every page that has the settings tabs.
const navClass = (item, pathname, isActive) => isActive || Boolean(item.paths?.includes(pathname));

// Live indicator for the dashboard's own connection to the server — green
// when connected, red while reconnecting — independent of WhatsApp itself.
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

  const label = connected ? tr('Live connection active') : tr('Live connection lost — reconnecting…');
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0" title={label} role="status" aria-label={label}>
      {connected && <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-red-500'}`} />
    </span>
  );
}

function CreditPill({ user, className = '' }) {
  const empty = user.balance <= 0;
  return (
    <NavLink
      to="/billing"
      title={tr('Buy credit')}
      className={`flex h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold tabular-nums transition hover:bg-soft sm:h-10 ${
        empty ? 'border-red-500/40 text-red-600 dark:text-red-300' : 'border-line text-ink'
      } ${className}`}
    >
      <LuWallet className="h-4 w-4" aria-hidden="true" />
      {formatUsd(user.balance)}
    </NavLink>
  );
}

function BrandBlock({ assistant, admin }) {
  return (
    <NavLink to="/dashboard" className="flex min-w-0 items-center gap-2.5 rounded-xl">
      <Logo size={36} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-display text-lg font-medium leading-none tracking-tight text-brand">
            {admin ? 'Sheuli' : assistant}
          </span>
          {!admin && <SocketStatusDot />}
        </span>
        <span className="mt-1 block truncate text-[11px] leading-none text-muted">
          {admin ? `${tr('Super admin')} · Bornosoft` : tr('A product of Bornosoft')}
        </span>
      </span>
    </NavLink>
  );
}

// Phone-only menu for the pages and settings that do not fit the tab bar.
function MoreMenu({ signedIn, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  const { user } = useAccount();
  const moreItems = user?.accountType === 'business' ? [...BUSINESS_ITEMS, ...MORE_ITEMS] : [BROADCAST_ITEM, ...MORE_ITEMS];

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={tr('More')}
        className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-card text-ink transition hover:bg-soft"
      >
        {open ? <LuX className="h-5 w-5" aria-hidden="true" /> : <LuEllipsis className="h-5 w-5" aria-hidden="true" />}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-64 animate-rise rounded-2xl border border-line bg-card p-2 shadow-lift">
          {moreItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-semibold ${
                  isActive ? 'bg-saffron/10 text-accent-strong' : 'text-ink hover:bg-soft'
                }`
              }
            >
              <item.icon className="h-5 w-5" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
          <div className="my-2 flex items-center justify-between gap-2 border-t border-line px-1 pt-2">
            <span className="text-xs font-semibold text-muted">{tr('Language & theme')}</span>
            <span className="flex gap-2">
              <LanguageToggle signedIn={signedIn} />
              <ThemeToggle />
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-300"
          >
            <LuLogOut className="h-5 w-5" aria-hidden="true" />
            {tr('Log out')}
          </button>
        </div>
      )}
    </div>
  );
}

export default function Layout({ children }) {
  const assistant = useAssistantName();
  const location = useLocation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { user, bot } = useAccount();
  // A super admin has a single dashboard and no assistant: no menu, no live
  // connection, no credit.
  const admin = isSuperAdmin(user);
  const business = user?.accountType === 'business';
  const navItems = admin ? [] : business ? [...NAV_ITEMS.slice(0, 3), ...BUSINESS_ITEMS, ...NAV_ITEMS.slice(3)] : [...NAV_ITEMS.slice(0, 3), BROADCAST_ITEM, ...NAV_ITEMS.slice(3)];
  const signedIn = Boolean(user) && !admin;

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

  const logoutButton = (
    <button type="button" onClick={handleLogout} aria-label={tr('Log out')} className="btn-secondary h-11 px-4 sm:h-10">
      <LuLogOut className="h-4 w-4" aria-hidden="true" />
      <span>{tr('Log out')}</span>
    </button>
  );

  return (
    <div className="app-shell min-h-screen lg:flex">
      <a
        href="#main"
        className="sr-only z-[60] rounded-[10px] bg-accent px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {tr('Skip to content')}
      </a>

      {/* Desktop sidebar */}
      {navItems.length > 0 && (
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-card/70 px-4 py-5 backdrop-blur-md lg:flex">
          <div className="px-2">
            <BrandBlock assistant={assistant} admin={admin} />
          </div>
          <nav aria-label={tr('Main')} className="mt-8 flex flex-col gap-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `group relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-semibold transition ${
                    navClass(item, location.pathname, isActive) ? 'bg-saffron/10 text-accent-strong' : 'text-muted hover:bg-soft hover:text-ink'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {navClass(item, location.pathname, isActive) && <span className="absolute -left-4 h-6 w-1 rounded-r-full bg-saffron" aria-hidden="true" />}
                    <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="mt-auto space-y-3">
            {user && !admin && (
              <NavLink to="/billing" className="band block p-4 transition-opacity hover:opacity-95">
                <span className="text-xs text-white/70">{tr('Credit left')}</span>
                <span className="mt-1 block text-2xl font-medium tabular-nums">{formatUsd(user.balance)}</span>
                <span className="mt-3 inline-flex text-xs font-medium text-white/85">{tr('Buy credit')} →</span>
              </NavLink>
            )}
            <div className="flex items-center gap-2">
              <LanguageToggle signedIn={signedIn} />
              <ThemeToggle />
              <button
                type="button"
                onClick={handleLogout}
                aria-label={tr('Log out')}
                title={tr('Log out')}
                className="ml-auto flex h-10 w-10 items-center justify-center rounded-full border border-line bg-card text-muted transition hover:border-red-500/40 hover:text-red-600"
              >
                <LuLogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <MadeBy className="px-1 text-xs" />
          </div>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar: phones and tablets always, desktop only when there is no sidebar */}
        <header className={`sticky top-0 z-40 border-b border-line bg-card/85 backdrop-blur-md ${navItems.length ? 'lg:hidden' : ''}`}>
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <BrandBlock assistant={assistant} admin={admin} />
            <div className="flex items-center gap-2">
              {user && !admin && <CreditPill user={user} className="hidden min-[400px]:flex" />}
              {navItems.length > 0 ? (
                <MoreMenu signedIn={signedIn} onLogout={handleLogout} />
              ) : (
                <>
                  <LanguageToggle signedIn={signedIn} />
                  <ThemeToggle />
                  {logoutButton}
                </>
              )}
            </div>
          </div>
        </header>

        {/* Bottom padding keeps content clear of the phone tab bar. */}
        <main id="main" className="flex flex-1 flex-col px-4 pb-28 pt-5 sm:px-6 md:pt-8 lg:px-10 lg:pb-10">
          {/* A column, so the footer stays at the bottom of short pages. */}
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">
            <div className="flex-1">
            {user && !admin && user.balance <= 0 && (
              <div role="alert" className="mb-5 flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
                <LuTriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p className="flex-1">
                  <strong>{tr('Your credit is finished.')}</strong> {tr('Auto-replies are paused until you add credit.')}
                </p>
                <NavLink to="/billing" className="btn-primary min-h-[36px] shrink-0 px-3 sm:min-h-[36px]">
                  {tr('Buy credit')}
                </NavLink>
              </div>
            )}
            {bot?.error && (
              <div role="alert" className="mb-5 rounded-2xl border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-yellow-800 dark:text-yellow-200">
                {bot.error}
              </div>
            )}
            {bot && bot.running && !bot.ready && !bot.error && (
              <div role="status" className="mb-5 flex items-center gap-3 rounded-2xl border border-line bg-soft p-4 text-sm text-muted">
                <Logo size={24} />
                {tr('Your assistant is starting up… this takes a few seconds.')}
              </div>
            )}
            {user && !admin && <AccountNotices />}
            {!admin && SETTINGS_PATHS.includes(location.pathname) && <SettingsTabs />}
            {children}
            </div>
          </div>
        </main>
      </div>

      {navItems.length > 0 && (
        <nav
          aria-label={tr('Main')}
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        >
          {TAB_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[56px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${
                  navClass(item, location.pathname, isActive) ? 'text-accent-strong' : 'text-muted hover:text-ink'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full transition ${navClass(item, location.pathname, isActive) ? 'bg-saffron/15' : ''}`}>
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  {item.short}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
