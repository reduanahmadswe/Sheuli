import { tr } from './i18n.js';

// Messages for the codes the server puts in the address after a Google flow.
const ERRORS = {
  google_off: tr('Google sign in is not set up on this server.'),
  too_many: tr('Too many attempts. Please try again later.'),
  expired: tr('That sign in took too long. Please try again.'),
  cancelled: tr('Google sign in was cancelled.'),
  google_failed: tr('Google sign in failed. Please try again.'),
  email_unverified: tr('Your Google email is not verified.'),
  disabled: tr('This account is disabled. Please contact the admin.'),
  link_required: tr('An account with this email already exists. Log in with your password, then connect Google on the Account page.'),
  other_google: tr('This email is linked to a different Google account.'),
  google_taken: tr('That Google account is already used by another account.'),
  no_account: tr('No account found for this Google login. Choose an account type and register.'),
  signup_closed: tr('Sign up is closed right now.'),
  calendar_scope: tr('Calendar permission was not given. Connect again and allow calendar access.'),
  calendar_offline: tr('Google did not grant lasting access. Please connect again.'),
  gmail_scope: tr('Gmail permission was not given. Connect again and allow reading and sending email.'),
  gmail_offline: tr('Google did not grant lasting access. Please connect again.'),
  sheets_scope: tr('Sheets permission was not given. Connect again and allow access to your sheets.'),
  sheets_offline: tr('Google did not grant lasting access. Please connect again.'),
  verify_expired: tr('This email link has expired or was already used. Log in and ask for a new one.')
};

export const googleError = (code) => (code ? ERRORS[code] || ERRORS.google_failed : '');

export function googleUrl(intent, accountType) {
  const params = new URLSearchParams({ intent });
  if (accountType) params.set('accountType', accountType);
  return `/api/auth/google?${params}`;
}
