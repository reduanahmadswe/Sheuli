// The two account roles and what each may do. Dependency-free so it can be unit
// tested directly (see backend/tests/roles.test.mjs).
//
// - user: has their own WhatsApp bot and dashboard.
// - superadmin: manages accounts, credit and roles. No bot, no WhatsApp.

export const ROLES = ['user', 'superadmin'];

export function isSuperAdmin(user) {
  return user?.role === 'superadmin';
}

export function canHaveBot(user) {
  return Boolean(user) && !user.disabled && !isSuperAdmin(user);
}

// The super admin named in the server's .env is re-promoted on every start, so
// the dashboard must not offer to change or disable it.
export function isProtectedAccount(user, envAdminEmail) {
  const email = String(envAdminEmail || '').trim().toLowerCase();
  return Boolean(email) && String(user?.email || '').toLowerCase() === email;
}

// Returns why `actor` may not give `target` this role, or null if they may.
// Nobody can change their own role, so at least one super admin always remains.
export function roleChangeError({ actor, target, role, envAdminEmail }) {
  if (!ROLES.includes(role)) return `Role must be one of: ${ROLES.join(', ')}.`;
  if (target.id === actor.id) return 'You cannot change your own role.';
  if (isProtectedAccount(target, envAdminEmail)) {
    return 'This super admin is set in the server .env and cannot be changed here.';
  }
  return null;
}
