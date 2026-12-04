import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { LuMailWarning, LuCircleCheck, LuInfo, LuMessageCircleQuestion, LuX } from 'react-icons/lu';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import { useAccount } from '../lib/account.js';
import { tr, language } from '../lib/i18n.js';

const TRIAL_REASONS = {
  device: tr('a free trial was already used on this device'),
  network: tr('a free trial was already used on this internet connection'),
  email: tr('this email (or a version of it) already had a free trial'),
  disposable: tr('temporary email addresses do not get free points'),
  admin: tr('the admin turned it off for this account')
};

const box = 'mb-5 flex flex-col gap-3 rounded-2xl border p-4 text-sm sm:flex-row sm:items-start';

function dismissedKey(user) {
  return `sheuli-trial-note-${user.id}`;
}

// Email check, free-trial and "Sheuli needs your answer" notices above every page.
export default function AccountNotices() {
  const { user, emailEnabled, freePoints } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState('');
  const [verifiedNow, setVerifiedNow] = useState(() => new URLSearchParams(location.search).get('verified') === '1');
  const [hideTrial, setHideTrial] = useState(() => {
    try {
      return Boolean(user && localStorage.getItem(dismissedKey(user)));
    } catch {
      return false;
    }
  });
  const [handoffs, setHandoffs] = useState(0);

  // Chats the assistant could not answer.
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .get('/handoff')
        .then(({ data }) => alive && setHandoffs(data.chats.filter((c) => c.needsOwnerAt).length))
        .catch(() => {});
    load();
    const socket = getSocket();
    socket.on('handoff:updated', load);
    return () => {
      alive = false;
      socket.off('handoff:updated', load);
    };
  }, []);

  useEffect(() => {
    if (!verifiedNow) return;
    const params = new URLSearchParams(location.search);
    params.delete('verified');
    navigate({ search: params.toString() }, { replace: true });
  }, [verifiedNow]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null;
  const points = freePoints.toLocaleString(language === 'bn' ? 'bn-BD' : 'en-IN');

  const resend = async () => {
    setSending(true);
    try {
      await api.post('/auth/resend-verification', { lang: language });
      setSentNote(tr('Sent. Check your inbox and the spam folder.'));
    } catch (err) {
      setSentNote(tr(err.response?.data?.error || 'Could not send. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  const hide = () => {
    setHideTrial(true);
    try {
      localStorage.setItem(dismissedKey(user), '1');
    } catch {
      // only for this visit then
    }
  };

  return (
    <>
      {verifiedNow && (
        <div role="status" className={`${box} border-emerald-500/30 bg-emerald-500/10 text-ink`}>
          <LuCircleCheck className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          <p className="flex-1">
            <strong>{tr('Email confirmed.')}</strong>{' '}
            {user.trialStatus === 'granted' ? tr('{points} free points were added to your account.', { points }) : ''}
          </p>
          <button type="button" onClick={() => setVerifiedNow(false)} aria-label={tr('Close')} className="self-start text-muted hover:text-ink">
            <LuX className="h-4 w-4" />
          </button>
        </div>
      )}

      {!user.emailVerified && emailEnabled && (
        <div role="alert" className={`${box} border-saffron/40 bg-saffron/10 text-ink`}>
          <LuMailWarning className="h-5 w-5 shrink-0 text-accent-strong" aria-hidden="true" />
          <div className="flex-1">
            <p>
              <strong>{tr('Confirm your email.')}</strong>{' '}
              {user.trialStatus === 'pending'
                ? tr('Open the link we sent to {email} to get your {points} free points.', { email: user.email, points })
                : tr('Open the link we sent to {email}.', { email: user.email })}
            </p>
            {sentNote && <p className="mt-1 text-xs text-muted">{sentNote}</p>}
          </div>
          <button type="button" onClick={resend} disabled={sending} className="btn-secondary min-h-[36px] shrink-0 px-3 sm:min-h-[36px]">
            {sending ? tr('Please wait…') : tr('Send the link again')}
          </button>
        </div>
      )}

      {user.trialStatus === 'blocked' && !hideTrial && (
        <div role="status" className={`${box} border-line bg-soft text-ink`}>
          <LuInfo className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
          <p className="flex-1">
            {tr('Free points were not added: {reason}.', { reason: TRIAL_REASONS[user.trialReason] || TRIAL_REASONS.device })}{' '}
            {tr('Sheuli still works: buy points to start, or contact us if this is a mistake.')}
          </p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={hide} aria-label={tr('Close')} className="btn-ghost min-h-[36px] px-2 sm:min-h-[36px]">
              <LuX className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {handoffs > 0 && location.pathname !== '/messages' && (
        <div role="alert" className={`${box} border-sky-500/30 bg-sky-500/10 text-ink`}>
          <LuMessageCircleQuestion className="h-5 w-5 shrink-0 text-sky-600" aria-hidden="true" />
          <p className="flex-1">
            <strong>{tr('Sheuli needs your answer.')}</strong>{' '}
            {tr('{n} chat(s) asked something the assistant did not know.', { n: handoffs })}
          </p>
          <NavLink to="/messages?filter=needs-you" className="btn-primary min-h-[36px] shrink-0 px-3 sm:min-h-[36px]">
            {tr('Answer now')}
          </NavLink>
        </div>
      )}
    </>
  );
}
