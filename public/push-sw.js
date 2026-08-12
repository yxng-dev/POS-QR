self.addEventListener("push", event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "HUMAMI", body: event.data?.text() || "Bạn có thông báo mới." };
  }

  const title = data.title || "HUMAMI";
  const options = {
    body: data.body || "Bạn có thông báo mới.",
    icon: data.icon || "/favicon.svg",
    badge: data.badge || "/favicon.svg",
    tag: data.tag || "humami-notification",
    renotify: true,
    requireInteraction: true,
    vibrate: [220, 100, 220],
    data: { url: data.url || "/tables", tableId: data.tableId, requestId: data.requestId },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "/tables", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("navigate" in client) await client.navigate(targetUrl);
      if ("focus" in client) return client.focus();
    }
    return self.clients.openWindow(targetUrl);
  })());
});
