"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, Check, LoaderCircle } from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import {
  phoneRegistration,
  stopPhoneNotifications,
  vapidApplicationKey,
} from "@/lib/phone-notifications";
import { orderIdValid } from "@/lib/push";

export function PhoneNotificationListener({
  onOpen,
}: {
  onOpen: (orderId: string | null) => void;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    const order = new URLSearchParams(window.location.search).get("order");
    if (orderIdValid(order)) {
      open.current(order);
      window.history.replaceState(null, "", "/");
    }
    if (!("serviceWorker" in navigator)) return;
    const handle = (event: MessageEvent) => {
      if (event.data?.type === "rustic-notification-click")
        open.current(
          orderIdValid(event.data.order_id) ? event.data.order_id : null,
        );
    };
    navigator.serviceWorker.addEventListener("message", handle);
    return () => navigator.serviceWorker.removeEventListener("message", handle);
  }, []);
  return null;
}

export function PhoneNotifications({ demo = false }: { demo?: boolean }) {
  const [capable, setCapable] = useState(false),
    [needsInstall, setNeedsInstall] = useState(false);
  const [config, setConfig] = useState<{
    enabled: boolean;
    publicKey: string | null;
  } | null>(null);
  const [enabled, setEnabled] = useState(false),
    [blocked, setBlocked] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  useEffect(() => {
    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installed =
      window.matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone;
    setNeedsInstall(ios && !installed);
    const supported =
      window.isSecureContext &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setCapable(supported);
    setBlocked(
      "Notification" in window && Notification.permission === "denied",
    );
    if (demo || !supported || (ios && !installed)) return;
    let disposed = false;
    apiRequest<{ enabled: boolean; publicKey: string | null }>("/api/push", {
      action: "config",
    })
      .then(async (settings) => {
        if (disposed) return;
        setConfig(settings);
        if (!settings.enabled) return;
        const reg = await phoneRegistration();
        registration.current = reg;
        if (!disposed) setReady(true);
        const subscription = await reg.pushManager.getSubscription();
        if (subscription) {
          const status = await apiRequest<{ enabled: boolean }>("/api/push", {
            action: "status",
            endpoint: subscription.endpoint,
          });
          if (!disposed)
            setEnabled(status.enabled && Notification.permission === "granted");
        }
      })
      .catch(() => {
        if (!disposed)
          setMessage(
            "Phone alerts could not connect. Try again after refreshing.",
          );
      });
    return () => {
      disposed = true;
    };
  }, [demo]);
  async function enable() {
    if (!config?.publicKey || !registration.current) return;
    // Request permission directly in the tap handler, before network awaits.
    const permissionPromise = Notification.requestPermission();
    setBusy(true);
    setMessage("");
    try {
      const permission = await permissionPromise;
      setBlocked(permission === "denied");
      if (permission !== "granted") {
        setMessage(
          "No alerts were enabled. You can allow them later from your browser settings.",
        );
        return;
      }
      await navigator.serviceWorker.ready;
      let subscription =
        await registration.current.pushManager.getSubscription();
      const applicationKey = vapidApplicationKey(config.publicKey);
      if (subscription) {
        const previous = subscription.options.applicationServerKey;
        const previousBytes = previous ? new Uint8Array(previous) : null;
        if (
          !previousBytes ||
          previousBytes.length !== applicationKey.length ||
          previousBytes.some((value, i) => value !== applicationKey[i])
        ) {
          await subscription.unsubscribe();
          subscription = null;
        }
      }
      if (!subscription)
        subscription = await registration.current.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationKey,
        });
      await apiRequest("/api/push", {
        action: "subscribe",
        subscription: subscription.toJSON(),
      });
      setEnabled(true);
      setMessage("Phone notifications are enabled on this device.");
    } catch {
      setMessage(
        "Phone alerts could not be enabled. Check your connection and browser settings, then try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function disable() {
    setBusy(true);
    setMessage("");
    try {
      await stopPhoneNotifications();
      setEnabled(false);
      setMessage("Phone alerts are off on this device.");
    } catch {
      setMessage(
        "Could not confirm the change. Turn off notifications in browser settings if needed.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    setMessage("");
    try {
      const subscription =
        await registration.current?.pushManager.getSubscription();
      if (!subscription) throw new Error("No subscription");
      await apiRequest("/api/push", {
        action: "test",
        endpoint: subscription.endpoint,
      });
      setMessage(
        "Test queued for this device. Check your phone notifications.",
      );
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "The test could not be sent.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={`phone-notifications ${enabled ? "enabled" : ""}`}
      aria-label="Phone notifications"
    >
      <div className="phone-notification-title">
        <Bell size={21} />
        <span>
          <h2>Phone notifications</h2>
          <small>
            {enabled
              ? "Enabled on this device"
              : "Delivery alerts on this phone"}
          </small>
        </span>
        {enabled && <Check size={18} />}
      </div>
      <p>
        Get alerts for new delivery offers, pickup readiness, and delivery
        updates. No SMS messages are sent.
      </p>
      {demo ? (
        <p className="notification-help">
          Phone alerts are available in the connected workspace. This demo sends
          no notifications.
        </p>
      ) : needsInstall ? (
        <p className="notification-help">
          On iPhone or iPad: open Rustic in Safari, tap Share → Add to Home
          Screen. Open it from that icon, then enable notifications here.
          Requires iOS/iPadOS 16.4 or newer.
        </p>
      ) : !capable ? (
        <p className="notification-help">
          Use the secure app link (HTTPS) in a browser that supports phone
          notifications.
        </p>
      ) : blocked ? (
        <p className="notification-help">
          Notifications are blocked for this app. Allow them in your browser or
          phone settings, then reopen Rustic.
        </p>
      ) : config && !config.enabled ? (
        <p className="notification-help">
          Phone alerts are being prepared. Your administrator can finish
          connecting them.
        </p>
      ) : null}
      {!demo && capable && !needsInstall && !blocked && (
        <div className="notification-actions">
          {enabled ? (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void test()}
              >
                <Bell size={16} /> Send test
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void disable()}
              >
                <BellOff size={16} /> Turn off
              </button>
            </>
          ) : (
            <button
              className="btn primary"
              disabled={busy || !config?.enabled || !ready}
              onClick={() => void enable()}
            >
              {busy ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Bell size={16} />
              )}{" "}
              Enable phone notifications
            </button>
          )}
        </div>
      )}
      {message && (
        <p className="notification-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
