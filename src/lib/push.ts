export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};
export type PushKind =
  "offer" | "ready" | "staff" | "account" | "test" | "driver_update";
export type PushJob = {
  id: string;
  lease: string;
  kind: PushKind;
  order_id: string | null;
  expires_at: string;
  attempts: number;
  subscription: BrowserSubscription;
};
export const orderIdValid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);

export function safePushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value),
      h = url.hostname;
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      (h === "fcm.googleapis.com" ||
        /^[a-z0-9-]+\.push\.apple\.com$/.test(h) ||
        /^[a-z0-9-]+\.push\.services\.mozilla\.com$/.test(h) ||
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(h))
    );
  } catch {
    return false;
  }
}
export function validPushSubscription(
  value: unknown,
): value is BrowserSubscription {
  if (!value || typeof value !== "object") return false;
  const s = value as BrowserSubscription;
  return (
    safePushEndpoint(s.endpoint) &&
    typeof s.keys?.p256dh === "string" &&
    /^[A-Za-z0-9_-]{87}=?$/.test(s.keys.p256dh) &&
    typeof s.keys?.auth === "string" &&
    /^[A-Za-z0-9_-]{22}(==)?$/.test(s.keys.auth)
  );
}
export function pushPayload(kind: PushKind, orderId: string | null) {
  const messages: Record<PushKind, string> = {
    offer: "A new delivery is available. Open Rustic to review it.",
    ready: "Your order is ready for pickup. Open Rustic for details.",
    staff: "A delivery status changed. Open Rustic to see the update.",
    account: "Your driver account was updated. Open Rustic for details.",
    test: "Phone notifications are working for this device.",
    driver_update: "Your delivery was updated. Open Rustic for details.",
  };
  return {
    title: "Rustic Grill",
    body: messages[kind] ?? messages.staff,
    order_id: orderIdValid(orderId) ? orderId : null,
    tag: `rustic-${kind}-${orderIdValid(orderId) ? orderId : "account"}`,
  };
}
