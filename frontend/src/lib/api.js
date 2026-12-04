import axios from 'axios';
import { deviceId, fingerprint } from './device.js';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true
});

// Sign up and login carry this browser's id and fingerprint (lib/device.js).
api.interceptors.request.use((config) => {
  if (String(config.url || '').startsWith('/auth')) {
    config.headers['X-Device-Id'] = deviceId();
    config.headers['X-Device-Fp'] = fingerprint();
  }
  return config;
});

export default api;
