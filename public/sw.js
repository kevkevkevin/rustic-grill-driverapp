/* Rustic uses this worker for phone alerts only. Customer pages and API
   responses are deliberately not cached for offline use. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("push", (event) => {
  let data = {};
  try {
    const parsed = event.data ? event.data.json() : {};
    data = parsed && typeof parsed === "object" ? parsed : {};
  } catch {}
  const order =
    typeof data.order_id === "string" &&
    /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(data.order_id)
      ? data.order_id
      : null;
  const title =
    data.title === "Rustic Grill · TEST ORDER"
      ? "Rustic Grill · TEST ORDER"
      : "Rustic Grill";
  event.waitUntil(
    self.registration.showNotification(title, {
      body:
        typeof data.body === "string"
          ? data.body.slice(0, 220)
          : "There is a delivery update. Open Rustic for details.",
      icon: "/app-icon-192.png",
      badge: "/app-icon-192.png",
      tag:
        typeof data.tag === "string" ? data.tag.slice(0, 100) : "rustic-update",
      data: {
        order_id: order,
        audience: data.audience === "customer" ? "customer" : "staff",
      },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const order = event.notification.data?.order_id;
  const customer = event.notification.data?.audience === "customer";
  const valid =
    typeof order === "string" &&
    /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(order);
  const path = customer
    ? valid
      ? `/?order=${encodeURIComponent(order)}`
      : "/"
    : valid
      ? `/staff?order=${encodeURIComponent(order)}`
      : "/staff";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const client = windows.find(
        (window) =>
          new URL(window.url).origin === self.location.origin &&
          (customer
            ? new URL(window.url).pathname === "/"
            : ["/staff", "/admin", "/manager", "/driver"].some((path) =>
                new URL(window.url).pathname.startsWith(path),
              )),
      );
      if (client) {
        client.postMessage({
          type: "rustic-notification-click",
          order_id: valid ? order : null,
          audience: customer ? "customer" : "staff",
        });
        await client.focus();
      } else await self.clients.openWindow(path);
    })(),
  );
});
