"use client";
import { apiRequest } from "./client-api";
import { storeRequest } from "./store-client";

export async function phoneRegistration() {
  return navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
}
export async function activePhoneRegistration(
  registration: ServiceWorkerRegistration,
) {
  if (registration.active) return registration;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Phone alerts took too long to connect.")),
          15000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export async function stopPhoneNotifications(customer = false, all = true) {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  let serverRemoved = false;
  try {
    const request = customer ? storeRequest : apiRequest;
    const result = await request<{ keepBrowserSubscription?: boolean }>(
      customer ? "/api/store/push" : "/api/push",
      {
        action: "unsubscribe",
        endpoint: subscription.endpoint,
        all,
      },
    );
    serverRemoved = true;
    if (result.keepBrowserSubscription) return;
  } catch {
    /* Revoking the browser subscription also prevents delivery. */
  }
  const browserRemoved = await subscription.unsubscribe().catch(() => false);
  if (!serverRemoved && !browserRemoved)
    throw new Error(
      "Could not turn off phone alerts. Use your browser notification settings.",
    );
}
export function vapidApplicationKey(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob(
    value.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (value.length % 4)) % 4),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
