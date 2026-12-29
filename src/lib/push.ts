export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};
export type PushKind =
  | "offer"
  | "ready"
  | "staff"
  | "account"
  | "test"
  | "driver_update"
  | "new_customer_order"
  | "customer_rejected"
  | "customer_confirmed"
  | "customer_ready"
  | "customer_pickup"
  | "customer_on_way"
  | "customer_delivered"
  | "customer_cancelled"
  | "customer_test";
export type PushJob = {
  test_order?: boolean;
  id: string;
  lease: string;
  kind: PushKind;
  order_id: string | null;
  expires_at: string;
  attempts: number;
  subscription: BrowserSubscription;
  message?: string | null;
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
export function pushPayload(
  kind: PushKind,
  orderId: string | null,
  message?: string | null,
  testOrder = false,
) {
  const messages: Record<PushKind, string> = {
    offer: "A new delivery is available. Open Rustic to review it.",
    ready: "Your order is ready for pickup. Open Rustic for details.",
    staff: "A delivery status changed. Open Rustic to see the update.",
    new_customer_order:
      "New online order for your branch. Open Rustic to accept or reject it.",
    customer_rejected:
      "The restaurant could not accept your order. Open your order for its message.",
    account: "Your driver account was updated. Open Rustic for details.",
    test: "Phone notifications are working for this device.",
    driver_update: "Your delivery was updated. Open Rustic for details.",
    customer_confirmed:
      "Your Rustic order is confirmed. The kitchen is preparing your food.",
    customer_ready: "Your Rustic food is ready and waiting for pickup.",
    customer_pickup: "Your driver has collected your Rustic order.",
    customer_on_way:
      "Your Rustic order is on the way. Open your order to follow the delivery.",
    customer_delivered:
      "Your Rustic order has been delivered. Enjoy your meal!",
    customer_cancelled:
      "Your Rustic order was cancelled. Open your order for details.",
    customer_test: "Order notifications are working on this device.",
  };
  return {
    title: testOrder ? "Rustic Grill · TEST ORDER" : "Rustic Grill",
    body:
      kind === "customer_rejected" && message
        ? `The restaurant could not accept your order: ${message
            .replace(/[\u0000-\u001f\u007f]/g, " ")
            .trim()
            .slice(0, 155)}`
        : (messages[kind] ?? messages.staff),
    order_id: orderIdValid(orderId) ? orderId : null,
    tag: `rustic-${kind}-${orderIdValid(orderId) ? orderId : "account"}`,
    ...(kind.startsWith("customer_") ? { audience: "customer" as const } : {}),
  };
}
