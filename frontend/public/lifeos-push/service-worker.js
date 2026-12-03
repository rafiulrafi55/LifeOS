self.addEventListener('push', (event) => {
  if (!event.data) return;

  const notification = event.data.json();
  event.waitUntil(
    self.registration.showNotification(notification.title || 'LifeOS reminder', {
      body: notification.body || '',
      tag: notification.tag,
      data: { url: notification.url || '../' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destination = new URL(event.notification.data?.url || '../', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const destinationPath = new URL(destination).pathname;
      const existingClient = clients.find((client) => new URL(client.url).pathname === destinationPath);
      if (existingClient) {
        return existingClient.navigate(destination).then((client) => (client || existingClient).focus());
      }
      return self.clients.openWindow(destination);
    })
  );
});
