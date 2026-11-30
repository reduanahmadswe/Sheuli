import { LuBell, LuCheck, LuDownload } from 'react-icons/lu';
import { useEffect, useState } from 'react';
import api from '../lib/api.js';
import { useCanInstall, promptInstall, isInstalled, isIos } from '../lib/install.js';
import { pushSupported, pushEnabled, enablePush, disablePush } from '../lib/push.js';
import { tr } from '../lib/i18n.js';

const BUTTON =
  'flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-bold text-ink hover:border-accent/50 disabled:opacity-50';

// Installing the site like an app, and notifications on this device.
export default function PhoneApp() {
  const canInstall = useCanInstall();
  const installed = isInstalled();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    pushEnabled().then(setOn).catch(() => {});
  }, []);

  const toggle = async () => {
    setBusy(true);
    setMessage('');
    try {
      if (on) {
        await disablePush();
        setOn(false);
      } else {
        const problem = await enablePush();
        if (problem) setMessage(problem);
        else setOn(true);
      }
    } catch (err) {
      setMessage(tr(err.response?.data?.error || 'Could not change notifications.'));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setMessage('');
    try {
      await api.post('/push/test');
      setMessage(tr('Sent. It should appear in a few seconds.'));
    } catch (err) {
      setMessage(tr(err.response?.data?.error || 'Could not send a test notification.'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {installed ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <LuCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />{' '}{tr('You are using the installed app.')}
          </p>
        ) : canInstall ? (
          <button type="button" onClick={promptInstall} className={BUTTON}>
            <LuDownload className="h-4 w-4" aria-hidden="true" />{' '}{tr('Install app')}
          </button>
        ) : (
          <p className="text-sm text-muted">
            {isIos()
              ? tr('On iPhone: open this site in Safari, tap Share, then “Add to Home Screen”.')
              : tr('To install, open your browser’s menu and choose “Install app” or “Add to Home screen”.')}
          </p>
        )}
      </div>

      {pushSupported() ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={toggle} disabled={busy} className={BUTTON}>
            <LuBell className="h-4 w-4" aria-hidden="true" />
            {on ? tr('Turn notifications off') : tr('Turn notifications on')}
          </button>
          {on && (
            <button type="button" onClick={test} className={BUTTON}>
              {tr('Send a test')}
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">
          {tr('Notifications need a secure (https) address. On iPhone, install the app first.')}
        </p>
      )}

      {message && (
        <p role="status" className="text-sm text-muted">
          {message}
        </p>
      )}
      <p className="text-xs text-muted">
        {tr('You are told about urgent messages, replies waiting for approval, reminders and a lost WhatsApp link.')}
      </p>
    </div>
  );
}
