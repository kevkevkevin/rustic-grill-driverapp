"use client";
import { apiRequest } from "./client-api";

export async function phoneRegistration() {
  return navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
}
export async function stopPhoneNotifications() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  let serverRemoved = false;
  try {
    await apiRequest("/api/push", {
      action: "unsubscribe",
      endpoint: subscription.endpoint,
    });
    serverRemoved = true;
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
