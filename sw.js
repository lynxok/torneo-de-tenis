const CACHE_NAME = 'smash-tennis-v1.7.11';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/version.json',
  '/favicon.png',
  '/Smash.png',
  '/profile-banner.jpg',
  '/tennis-balls-banner.jpg',
  '/manifest.json'
];

// Message listener: Immediate skipWaiting when client requests update
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Install: Cache critical assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('PWA: Some static assets failed to precache', err);
      });
    })
  );
  self.skipWaiting();
});

// Activate: Clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

// Fetch:
// 1. Navigation requests (HTML) & version.json -> Network-First (always freshest version when online)
// 2. Supabase API calls / non-GET -> bypass cache
// 3. Static assets -> Stale-While-Revalidate
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Do not cache non-HTTP(S), Supabase API calls, or non-GET requests
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || event.request.method !== 'GET' || url.hostname.includes('supabase.co')) {
    return;
  }

  // version.json -> ALWAYS NETWORK ONLY with cache bypass
  if (url.pathname === '/version.json') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).catch(() => caches.match('/version.json'))
    );
    return;
  }

  // HTML / Navigation -> Network-First (crucial for mobile auto-updates)
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy).catch(() => {}));
          }
          return networkResponse;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Other assets (images, css, js bundles) -> Cache-first with background revalidation
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      // If found in cache, return it but also fetch in background
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            // Clone synchronously before returning the response to the page
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, copy).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => new Response('', { status: 408, statusText: 'Network unavailable' }));

      // Always return a valid Response — never undefined
      return cachedResponse || fetchPromise;
    })
  );
});

// ==========================================
// PWA WEB PUSH NOTIFICATION LISTENERS
// ==========================================

// Push Event: Received from Web Push Server
self.addEventListener('push', (event) => {
  let notificationData = {
    title: '🎾 Smash Tenis',
    body: 'Tienes una nueva actualización deportiva.',
    icon: '/Smash.png',
    badge: '/favicon.png',
    tag: 'smash-notification',
    data: {
      url: '/'
    }
  };

  if (event.data) {
    try {
      const payload = event.data.json();
      notificationData = {
        ...notificationData,
        ...payload,
        data: {
          ...notificationData.data,
          ...(payload.data || {})
        }
      };
    } catch (e) {
      notificationData.body = event.data.text() || notificationData.body;
    }
  }

  const options = {
    body: notificationData.body,
    icon: notificationData.icon || '/Smash.png',
    badge: notificationData.badge || '/favicon.png',
    tag: notificationData.tag || 'smash-general',
    vibrate: [200, 100, 200],
    renotify: true,
    data: notificationData.data
  };

  event.waitUntil(
    self.registration.showNotification(notificationData.title, options)
  );
});

// Notification Click: Focus existing window or open target URL
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          client.focus();
          if (targetUrl && client.navigate) {
            return client.navigate(targetUrl);
          }
          return;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

