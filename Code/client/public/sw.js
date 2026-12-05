/* Shows push notifications. Payloads carry a title and a path, never message text. */
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "Privy", {
      data: { url: data.url || "/chats" },
      // one per conversation: a later one takes the place of the earlier
      tag: data.url || "/chats",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data.url));
});
