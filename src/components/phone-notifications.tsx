"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, Check, LoaderCircle } from "lucide-react";
import { apiRequest as staffRequest } from "@/lib/client-api";
import { storeRequest } from "@/lib/store-client";
import {
  phoneRegistration,
  activePhoneRegistration,
  stopPhoneNotifications,
  vapidApplicationKey,
} from "@/lib/phone-notifications";
import { orderIdValid } from "@/lib/push";

export function PhoneNotificationListener({
  onOpen,
  customer = false,
}: {
  onOpen: (orderId: string | null) => void;
  customer?: boolean;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    const order = new URLSearchParams(window.location.search).get("order");
    if (orderIdValid(order)) {
      open.current(order);
      const url = new URL(window.location.href);
      url.searchParams.delete("order");
      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash,
      );
    }
    if (!("serviceWorker" in navigator)) return;
    const handle = (event: MessageEvent) => {
      if (
        event.data?.type === "rustic-notification-click" &&
        (event.data.audience === "customer") === customer
      )
        open.current(
          orderIdValid(event.data.order_id) ? event.data.order_id : null,
        );
    };
    navigator.serviceWorker.addEventListener("message", handle);
    return () => navigator.serviceWorker.removeEventListener("message", handle);
  }, [customer]);
  return null;
}

export function usePhoneNotifications({
  demo = false,
  customer = false,
  ar = false,
  active = true,
  identityKey = "",
}: {
  demo?: boolean;
  customer?: boolean;
  ar?: boolean;
  active?: boolean;
  identityKey?: string;
}) {
  const apiRequest = useCallback(
    function request<T>(path: string, input: object) {
      return customer
        ? storeRequest<T>("/api/store/push", input)
        : staffRequest<T>(path, input);
    },
    [customer],
  );
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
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
  const [loaded, setLoaded] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const working = useRef(false);
  const generation = useRef(0);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  useEffect(() => {
    const version = ++generation.current;
    setEnabled(false);
    setBusy(false);
    working.current = false;
    setReady(false);
    setLoaded(false);
    setMessage("");
    setConfig(null);
    registration.current = null;
    if (!active) return;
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
    if (demo || !supported || (ios && !installed)) {
      setLoaded(true);
      return;
    }
    let disposed = false;
    const inspect = () => {
      if (working.current) return;
      setBlocked(Notification.permission === "denied");
      if (Notification.permission !== "granted") setEnabled(false);
      void apiRequest<{ enabled: boolean; publicKey: string | null }>(
        "/api/push",
        {
          action: "config",
        },
      )
        .then(async (settings) => {
          if (disposed || version !== generation.current) return;
          setConfig(settings);
          if (!settings.enabled) {
            setEnabled(false);
            setReady(false);
            return;
          }
          const reg = await phoneRegistration();
          if (disposed || version !== generation.current) return;
          registration.current = reg;
          if (!disposed) setReady(true);
          const subscription = await reg.pushManager.getSubscription();
          if (disposed || version !== generation.current) return;
          if (subscription) {
            const status = await apiRequest<{ enabled: boolean }>("/api/push", {
              action: "status",
              endpoint: subscription.endpoint,
            });
            if (!disposed && !working.current)
              setEnabled(
                status.enabled && Notification.permission === "granted",
              );
          } else if (!disposed && !working.current) setEnabled(false);
        })
        .catch(() => {
          if (!disposed) {
            setEnabled(false);
            setReady(false);
            setMessage(
              "Phone alerts could not connect. Try again after refreshing.",
            );
          }
        })
        .finally(() => {
          if (!disposed) setLoaded(true);
        });
    };
    inspect();
    window.addEventListener("focus", inspect);
    return () => {
      disposed = true;
      generation.current++;
      working.current = false;
      window.removeEventListener("focus", inspect);
    };
  }, [demo, apiRequest, active, identityKey, refreshKey]);
  async function enable() {
    if (
      !config?.publicKey ||
      !registration.current ||
      working.current ||
      blocked ||
      needsInstall ||
      !capable
    )
      return false;
    const version = generation.current;
    working.current = true;
    setBusy(true);
    setMessage("");
    try {
      // Keep the browser permission request inside the original tap gesture.
      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();
      if (version !== generation.current) return false;
      setBlocked(permission === "denied");
      if (permission !== "granted") {
        setMessage(
          "No alerts were enabled. You can allow them later from your browser settings.",
        );
        return false;
      }
      await activePhoneRegistration(registration.current);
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
      if (version !== generation.current) return false;
      await apiRequest("/api/push", {
        action: "subscribe",
        subscription: subscription.toJSON(),
      });
      setEnabled(true);
      setMessage("Phone notifications are enabled on this device.");
      return true;
    } catch {
      setMessage(
        "Phone alerts could not be enabled. Check your connection and browser settings, then try again.",
      );
      return false;
    } finally {
      if (version === generation.current) {
        working.current = false;
        setBusy(false);
      }
    }
  }
  async function disable() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    try {
      await stopPhoneNotifications(customer, false);
      setEnabled(false);
      setMessage("Phone alerts are off on this device.");
    } catch {
      setMessage(
        "Could not confirm the change. Turn off notifications in browser settings if needed.",
      );
    } finally {
      working.current = false;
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
  const help = demo
    ? tr(
        "Phone alerts require a connected Rustic account. This preview sends no alerts.",
        "تتطلب الإشعارات حساب رستك متصلاً. المعاينة لا ترسل إشعارات.",
      )
    : needsInstall
      ? tr(
          "On iPhone: open Rustic in Safari, tap Share → Add to Home Screen, then open that icon to enable alerts.",
          "على الآيفون: افتح رستك في سفاري، اضغط مشاركة ← إضافة إلى الشاشة الرئيسية، ثم افتح التطبيق من الأيقونة لتفعيل الإشعارات.",
        )
      : !capable
        ? tr(
            "Open the secure Rustic link in Safari or Chrome with notification support. In-app browsers may not support alerts.",
            "افتح رابط رستك الآمن في سفاري أو كروم الذي يدعم الإشعارات. قد لا تدعم المتصفحات داخل التطبيقات التنبيهات.",
          )
        : blocked
          ? tr(
              "Notifications are blocked. Open this site's browser settings, allow notifications, then return to Rustic.",
              "الإشعارات محظورة. افتح إعدادات هذا الموقع في المتصفح واسمح بالإشعارات، ثم عد إلى رستك.",
            )
          : config && !config.enabled
            ? tr(
                "Alerts are not connected yet. Contact your branch administrator.",
                "لم يتم ربط الإشعارات بعد. تواصل مع مسؤول الفرع.",
              )
            : !ready && loaded
              ? tr(
                  "Could not connect phone alerts. Check your connection and reopen this screen.",
                  "تعذر الاتصال بالإشعارات. تحقق من اتصالك وأعد فتح هذه الشاشة.",
                )
              : "";
  return {
    demo,
    capable,
    needsInstall,
    config,
    enabled,
    blocked,
    busy,
    message,
    ready,
    loaded,
    canEnable:
      !demo &&
      capable &&
      !needsInstall &&
      !blocked &&
      !!config?.enabled &&
      ready,
    help,
    enable,
    disable,
    test,
    refresh: () => setRefreshKey((value) => value + 1),
  };
}

export type PhoneNotificationState = ReturnType<typeof usePhoneNotifications>;

export function PhoneNotifications(props: {
  demo?: boolean;
  customer?: boolean;
  ar?: boolean;
}) {
  const controller = usePhoneNotifications(props);
  return (
    <PhoneNotificationSettings
      controller={controller}
      customer={props.customer}
      ar={props.ar}
    />
  );
}

export function PhoneNotificationSettings({
  controller,
  customer = false,
  ar = false,
  compact = false,
}: {
  controller: PhoneNotificationState;
  customer?: boolean;
  ar?: boolean;
  compact?: boolean;
}) {
  const {
    demo,
    capable,
    needsInstall,
    config,
    enabled,
    blocked,
    busy,
    message,
    ready,
    enable,
    disable,
    test,
  } = controller;
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  if (compact)
    return (
      <details className="phone-settings-compact">
        <summary>
          <Bell size={19} />
          <span>
            {tr(
              customer ? "Order alerts" : "Phone alerts",
              customer ? "تنبيهات الطلب" : "تنبيهات الهاتف",
            )}
          </span>
          <small>
            {tr(enabled ? "On" : "Off", enabled ? "مفعلة" : "متوقفة")}
          </small>
          <span aria-hidden="true">⌄</span>
        </summary>
        <PhoneNotificationSettings
          controller={controller}
          customer={customer}
          ar={ar}
        />
      </details>
    );
  return (
    <section
      className={`phone-notifications ${enabled ? "enabled" : ""}`}
      aria-label={tr("Phone notifications", "إشعارات الهاتف")}
    >
      <div className="phone-notification-title">
        <Bell size={21} />
        <span>
          <h2>
            {tr(
              customer ? "Order notifications" : "Phone notifications",
              customer ? "إشعارات الطلب" : "إشعارات الهاتف",
            )}
          </h2>
          <small>
            {enabled
              ? tr("Enabled on this device", "مفعّلة على هذا الجهاز")
              : tr(
                  "Delivery alerts on this phone",
                  "تنبيهات التوصيل على هذا الهاتف",
                )}
          </small>
        </span>
        {enabled && <Check size={18} />}
      </div>
      <p>
        {customer
          ? tr(
              "Choose Allow notifications to hear when your order is confirmed, ready, picked up and delivered. You can keep checking My orders without allowing notifications.",
              "اسمح بالإشعارات لتصلك تحديثات تأكيد الطلب وتجهيزه واستلامه وتوصيله. يمكنك متابعة طلباتي دون تفعيل الإشعارات.",
            )
          : "Get alerts for new delivery offers, pickup readiness, and delivery updates. No SMS messages are sent."}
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
                <Bell size={16} /> {tr("Send test", "إرسال تجربة")}
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void disable()}
              >
                <BellOff size={16} /> {tr("Turn off", "إيقاف")}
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
              {tr(
                customer
                  ? "Allow order notifications"
                  : "Enable phone notifications",
                customer ? "السماح بإشعارات الطلب" : "تفعيل إشعارات الهاتف",
              )}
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
