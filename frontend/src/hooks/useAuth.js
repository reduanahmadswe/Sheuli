import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api.js';
import { setAssistantName } from '../lib/identity.js';
import { setAccount, isSuperAdmin } from '../lib/account.js';
import { closeSocket } from '../lib/socket.js';
import { disablePush } from '../lib/push.js';
import { language } from '../lib/i18n.js';

// Each user's own assistant name lives in their bot's settings.
async function loadAssistantName() {
  try {
    const { data } = await api.get('/settings');
    setAssistantName(data.assistantName);
  } catch {
    // Bot may still be starting; the default name is fine meanwhile.
  }
}

export function useAuth() {
  const [authenticated, setAuthenticated] = useState(null); // null = loading
  const [checking, setChecking] = useState(true);
  const [signupEnabled, setSignupEnabled] = useState(true);

  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(false);

  const apply = useCallback((data) => {
    setGoogleEnabled(Boolean(data.googleEnabled));
    setEmailEnabled(Boolean(data.emailEnabled));
    setAuthenticated(Boolean(data.authenticated));
    setSignupEnabled(data.signupEnabled !== false);
    setAssistantName(data.assistantName);
    setAccount(data.authenticated ? data : null);
    // A super admin has no bot to ask.
    if (data.authenticated && !isSuperAdmin(data.user)) loadAssistantName();
  }, []);

  const checkAuth = useCallback(async () => {
    setChecking(true);
    try {
      const { data } = await api.get('/auth/me');
      apply(data);
    } catch {
      setAuthenticated(false);
    } finally {
      setChecking(false);
    }
  }, [apply]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = useCallback(
    async (email, password) => {
      const { data } = await api.post('/auth/login', { email, password });
      closeSocket();
      apply(data);
    },
    [apply]
  );

  const signup = useCallback(
    async (name, email, password, accountType) => {
      const { data } = await api.post('/auth/signup', { name, email, password, accountType, lang: language });
      closeSocket();
      apply(data);
    },
    [apply]
  );

  const logout = useCallback(async () => {
    // While still logged in, so the server can forget this device.
    await disablePush().catch(() => {});
    await api.post('/auth/logout');
    closeSocket();
    // The account stays in the store until the login page checks again:
    // clearing it here would make a super admin's page render the user
    // dashboard for a moment on the way out.
    setAuthenticated(false);
  }, []);

  return { authenticated, checking, signupEnabled, googleEnabled, emailEnabled, login, signup, logout, refresh: checkAuth };
}

export default useAuth;
