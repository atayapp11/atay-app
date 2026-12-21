// Atay service worker.
// Its only job: receive a Web Push while the app is closed and open the right chat when the
// notification is tapped. It caches nothing, so it can never serve a stale build.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { title: 'Atay', body: event.data ? event.data.text() : '' }; }
  const data = payload.data || {};
  const title = payload.title || 'Atay';
  const options = {
    body: payload.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.matchId ? 'atay-' + data.matchId : 'atay',
    renotify: true,
    data,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.matchId ? '/?chat=' + encodeURIComponent(data.matchId) : '/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        client.postMessage({ type: 'open-chat', matchId: data.matchId || null });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
