// A random id for this browser (kept in localStorage; the server also keeps
// it in a cookie) and a fingerprint of stable browser traits. The server uses
// them only to give the free trial once per device, never to track people.
const KEY = 'sheuli-device';

function randomId() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(id || '')) {
      id = randomId();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

// Two 32-bit hashes side by side: enough to tell browsers apart, not reversible.
function hash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function canvasTrace() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'top';
    ctx.font = '16px Arial';
    ctx.fillStyle = '#f60';
    ctx.fillRect(10, 5, 100, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('Sheuli শিউলি 🌸', 4, 8);
    return canvas.toDataURL();
  } catch {
    return '';
  }
}

let cached = '';
export function fingerprint() {
  if (cached) return cached;
  try {
    const n = window.navigator;
    const s = window.screen || {};
    const parts = [
      n.userAgent,
      n.platform,
      (n.languages || [n.language]).join(','),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      `${s.width}x${s.height}x${s.colorDepth}`,
      window.devicePixelRatio,
      n.hardwareConcurrency,
      n.deviceMemory,
      n.maxTouchPoints,
      canvasTrace()
    ];
    cached = `fp${hash(parts.join('|'))}${hash(parts.reverse().join('#'))}`;
  } catch {
    cached = '';
  }
  return cached;
}
