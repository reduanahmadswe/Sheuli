import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api.js';
import { setAssistantName } from '../lib/identity.js';
import { setAccount } from '../lib/account.js';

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

  const apply = useCallback((data) => {
    setAuthenticated(Boolean(data.authenticated));
    setSignupEnabled(data.signupEnabled !== false);
    setAssistantName(data.assistantName);
    setAccount(data.authenticated ? data : null);
    if (data.authenticated) loadAssistantName();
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
      apply(data);
    },
    [apply]
  );

  const signup = useCallback(
    async (name, email, password) => {
      const { data } = await api.post('/auth/signup', { name, email, password });
      apply(data);
    },
    [apply]
  );

  const logout = useCallback(async () => {
    await api.post('/auth/logout');
    setAccount(null);
    setAuthenticated(false);
  }, []);

  return { authenticated, checking, signupEnabled, login, signup, logout, refresh: checkAuth };
}

export default useAuth;
