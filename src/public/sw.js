/* Utazora Mobile PWA Service Worker
 * Security & freshness contract:
 *   - Caches ONLY public static shell assets (/assets/*, /manifest.webmanifest, /favicon.svg).
 *   - NEVER caches /api/*, /events, /mcp, /health, or any non-GET / credentialed dynamic response.
 *   - Uses network-first so server upgrades take effect immediately without sticky stale bundles.
 */
const CACHE_NAME = 'ahub-shell-v6';
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/favicon.svg',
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

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#0d0c10" />
  <title>Utazora · Offline</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0d0c10; color: #f4efe6; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
    main { max-width: 380px; background: #1a181e; border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 24px; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 16px; color: #b9b1a8; font-size: 14px; line-height: 1.5; }
    a { display: inline-block; padding: 10px 18px; border-radius: 8px; background: #d2301f; color: #fff8ee; text-decoration: none; font-weight: 600; font-size: 14px; }
  </style>
</head>
<body>
  <main>
    <h1>Utazora is unreachable</h1>
    <p>Make sure your local Utazora server is running and your LAN or Tailscale connection is active, then reload.</p>
    <a href="/">Reconnect</a>
  </main>
</body>
</html>`;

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
      fetch(request).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          }),
      ),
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
