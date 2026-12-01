// Service worker: makes the site installable, shows an offline page and turns
// push messages into notifications. Account data (/api) is never cached.
const CACHE = 'sheuli-v2';
const SHELL = ['/offline.html', '/icons/icon-192.png', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io')) return;

  // Pages come from the network so a new release shows at once.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }

  // Built files carry a hash in their name, so a cached copy is always right.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});

// A push carries no content: the text is fetched from our own server with the
// user's login, so nothing about their chats passes through the push service.
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let note = null;
      try {
        const response = await fetch('/api/push/latest', { credentials: 'include' });
        if (response.ok) note = await response.json();
      } catch {
        // Fall back to the general notification below.
      }
      await self.registration.showNotification(note?.title || 'Sheuli', {
        body: note?.body || 'Something new is waiting. Open to see it.',
        icon: '/icons/icon-192.png',
        tag: note?.tag || 'sheuli',
        data: { url: note?.url || '/' }
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  // Only ever open our own pages.
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      if (open) return open.focus().then((client) => client?.navigate(url));
      return self.clients.openWindow(url);
    })
  );
});
