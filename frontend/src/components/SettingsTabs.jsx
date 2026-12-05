import { LuBlocks, LuBookOpen, LuUserRound, LuMessageSquare, LuScrollText } from 'react-icons/lu';
import { NavLink } from 'react-router-dom';
import { tr } from '../lib/i18n.js';

// Everything that used to be separate menu items now lives under "Settings",
// one tab per page. The pages keep their own addresses.
export const SETTINGS_TABS = [
  { to: '/account', label: tr('Account & connections'), short: tr('Connections'), icon: LuBlocks },
  { to: '/profile', label: tr('My assistant'), short: tr('Assistant'), icon: LuUserRound },
  { to: '/knowledge', label: tr('Knowledge Base'), short: tr('Knowledge'), icon: LuBookOpen },
  { to: '/settings', label: tr('Replies'), short: tr('Replies'), icon: LuMessageSquare },
  { to: '/logs', label: tr('Logs'), short: tr('Logs'), icon: LuScrollText }
];

export const SETTINGS_PATHS = SETTINGS_TABS.map((t) => t.to);

export default function SettingsTabs() {
  return (
    <nav aria-label={tr('Settings')} className="card mb-5 grid max-w-5xl grid-cols-5 gap-1 p-1">
      {SETTINGS_TABS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            `flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-[11px] font-semibold transition sm:flex-row sm:gap-2 sm:text-sm ${
              isActive ? 'bg-accent text-white' : 'text-muted hover:bg-soft hover:text-ink'
            }`
          }
        >
          <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="lg:hidden">{item.short}</span>
          <span className="hidden lg:inline">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
