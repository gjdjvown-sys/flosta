/* Firebase Cloud Messaging Service Worker for Flosta */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'فلوستا - Flosta',
    body: 'لديك إشعار جديد',
    icon: '/src/assets/images/flosta_logo_avatar_1796978507762.jpg',
    data: { url: '/' },
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      const notif = parsed.notification || parsed;
      payload = {
        title: notif.title || payload.title,
        body: notif.body || payload.body,
        icon: notif.icon || payload.icon,
        data: parsed.data || notif.data || { url: '/' },
      };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.icon,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [120, 60, 120],
      data: payload.data,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'FLOSTA_NOTIFICATION_CLICK',
            data: event.notification.data,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});
