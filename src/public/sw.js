/* Utazora Mobile PWA Service Worker
 * Security & freshness contract:
 *   - Caches ONLY public static shell assets (/assets/*, /manifest.webmanifest, /favicon.svg, /notice.html).
 *   - NEVER caches /api/*, /events, /mcp, /health, or any non-GET / credentialed dynamic response.
 *   - Uses network-first so server upgrades take effect immediately without sticky stale bundles.
 */
const CACHE_NAME = 'ahub-shell-v7';
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/favicon.svg',
  '/notice.html',
  '/assets/notice.js',
  '/assets/i18n.js',
  '/assets/looks-boot.js',
  '/assets/app.css',
  '/assets/inter.woff2',
  '/assets/wordmark.svg',
  '/assets/you-call.svg',
  '/assets/coil.svg',
  '/assets/dragon-dark.webp',
  '/assets/dragon-light.webp',
  '/assets/app-icon-192.png',
  '/assets/app-icon-512.png',
];

/** What a person sees while the room cannot be reached. */
async function closedRoom() {
  const page = await caches.match('/notice.html');
  return new Response(page ? await page.text() : 'Utazora cannot be reached. Open it on the computer, then load this page again.', {
    status: 503,
    headers: { 'Content-Type': `text/${page ? 'html' : 'plain'}; charset=utf-8`, 'Cache-Control': 'no-store' },
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('ahub-shell-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isDynamicPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname === '/events' ||
    pathname === '/mcp' ||
    pathname === '/health'
  );
}

function isStaticShellPath(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.svg'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('authorization')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isDynamicPath(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(closedRoom),
    );
    return;
  }

  if (isStaticShellPath(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request)),
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Utazora', body: 'An agent needs your attention.', tag: 'agent-hub', url: '/' };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') payload = { ...payload, ...parsed };
    } catch {
      try {
        const text = event.data.text();
        if (text) payload.body = text;
      } catch { /* fallback default */ }
    }
  }
  const targetUrl = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';
  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'Utazora'), {
      body: String(payload.body || ''),
      icon: '/assets/app-icon-192.png',
      badge: '/assets/app-icon-192.png',
      tag: String(payload.tag || 'agent-hub'),
      renotify: true,
      data: { url: targetUrl },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url;
  const targetUrl = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    }),
  );
});
