"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, Check, LocateFixed, LoaderCircle, Radio } from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import {
  emptySharing,
  LocationPublisher,
  type SharingState,
} from "@/lib/location-publisher";
import { locationAge, trackingFreshness } from "@/lib/tracking";
import { requestLocation } from "@/lib/online-location";
import { prepareDriverOnline } from "@/lib/driver-readiness";
import type { PhoneNotificationState } from "./phone-notifications";

export function useOnlineDriverTracking(
  driverId: string,
  approved: boolean,
  onRefresh: () => void,
) {
  const publisher = useRef<LocationPublisher | null>(null);
  const generation = useRef(0);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  const [state, setState] = useState<SharingState>(emptySharing);
  useEffect(() => {
    setState(emptySharing);
    if (!approved || !navigator.geolocation || !window.isSecureContext) return;
    const p = new LocationPublisher(
      driverId,
      driverId,
      navigator.geolocation,
      async ({ order_id: _order, ...input }) => {
        const result = await apiRequest<{ result: string | boolean | null }>(
          "/api/presence",
          input,
        );
        if (input.action === "start" || input.action === "stop")
          refresh.current();
        return result;
      },
      setState,
    );
    publisher.current = p;
    return () => {
      generation.current++;
      p.dispose();
      if (publisher.current === p) publisher.current = null;
    };
  }, [driverId, approved]);
  return {
    ...state,
    start: async () => {
      const version = ++generation.current;
      const p = publisher.current;
      if (!p || !navigator.geolocation || !window.isSecureContext) {
        setState({
          ...emptySharing,
          status: "error",
          error:
            "Location is unavailable. Open the secure Rustic app link and turn on device location.",
        });
        return false;
      }
      setState({ ...emptySharing, status: "starting" });
      try {
        const fix = await requestLocation(navigator.geolocation);
        if (version !== generation.current) return false;
        const started = await p.start(fix);
        refresh.current();
        return started;
      } catch (error) {
        if (version === generation.current)
          setState({
            ...emptySharing,
            status: "error",
            error:
              error instanceof Error
                ? error.message
                : "Turn on location and try again.",
          });
        return false;
      }
    },
    stop: async () => {
      generation.current++;
      await publisher.current?.stop();
      refresh.current();
    },
  };
}

export type DriverTracking = ReturnType<typeof useOnlineDriverTracking>;

export function DriverTrackingPanel({
  tracking,
  onEnable,
  compact = false,
}: {
  tracking: DriverTracking;
  onEnable: () => void;
  compact?: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const active = ["starting", "waiting", "sharing"].includes(tracking.status);
  const waiting = ["starting", "stopping"].includes(tracking.status);
  const live =
    trackingFreshness(tracking.location, now) === "live" && !tracking.error;
  if (compact)
    return (
      <section
        className={`driver-location-status ${live ? "live" : ""}`}
        aria-label="Live location sharing"
      >
        <LocateFixed size={16} />
        <span>
          <strong>{live ? "GPS live" : "Location needs attention"}</strong>
          <small>
            {live
              ? "Keep Rustic open for location updates"
              : tracking.error || "Finish setup to share your location"}
          </small>
        </span>
        <button onClick={onEnable}>Setup</button>
      </section>
    );
  return (
    <section
      className={`driver-tracking-panel ${live ? "live" : ""}`}
      aria-label="Live location sharing"
    >
      <div>
        <LocateFixed size={22} />
        <span>
          <strong>
            {live
              ? "Live location is sharing"
              : active
                ? "Waiting for a GPS update"
                : "Enable your location"}
          </strong>
          <small>
            {tracking.location
              ? `Last shared ${locationAge(tracking.location, now)} · ±${Math.round(tracking.location.accuracy ?? 0)} m`
              : "Visible to your admin and branch managers while you’re online."}
          </small>
        </span>
      </div>
      <p>
        Keep Rustic open for current GPS updates. Going offline stops location
        sharing.
      </p>
      {tracking.error && (
        <p className="tracking-error" role="status">
          {tracking.error}
        </p>
      )}
      <button
        className={`driver-button ${active ? "secondary" : "primary"}`}
        disabled={waiting}
        onClick={() => (active ? void tracking.stop() : onEnable())}
      >
        {waiting ? (
          <LoaderCircle size={18} className="spin" />
        ) : (
          <Radio size={18} />
        )}
        {active ? "Go offline & stop sharing" : "Enable location"}
      </button>
    </section>
  );
}

export function OnlineLocationPrompt({
  open,
  tracking,
  notifications,
  onClose,
  onReady,
  busy = false,
}: {
  open: boolean;
  tracking: DriverTracking;
  notifications: PhoneNotificationState;
  onClose: () => void | Promise<void>;
  onReady: () => void;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const running = useRef(false);
  const [stage, setStage] = useState<"notifications" | "location" | null>(null);
  const pending =
    !!stage ||
    busy ||
    notifications.busy ||
    tracking.status === "starting" ||
    tracking.status === "stopping";
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="driver-location-dialog"
      aria-labelledby="online-location-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <span className="driver-location-symbol">
        <LocateFixed size={30} />
      </span>
      <h2 id="online-location-title">Ready to go online?</h2>
      <p>Enable both so you can receive offers and your branch can find you.</p>
      <div className="driver-permission-checklist">
        <div className={notifications.enabled ? "ready" : ""}>
          <Bell size={20} />
          <span>
            <strong>Notifications</strong>
            <small>
              {notifications.enabled
                ? "Enabled on this phone"
                : "New offers and pickup alerts"}
            </small>
          </span>
          {notifications.enabled && <Check size={18} />}
        </div>
        <div className={tracking.status === "sharing" ? "ready" : ""}>
          <LocateFixed size={20} />
          <span>
            <strong>Location</strong>
            <small>
              {tracking.status === "sharing"
                ? "Sharing with your branch"
                : "Your admin and manager can see you online"}
            </small>
          </span>
          {tracking.status === "sharing" && <Check size={18} />}
        </div>
      </div>
      {notifications.help && (
        <p className="permission-help">{notifications.help}</p>
      )}
      {notifications.message && !notifications.enabled && (
        <p role="alert" className="tracking-error">
          {notifications.message}
        </p>
      )}
      <p className="location-prompt-note">
        Both are required. Keep Rustic open for live GPS; going offline stops
        sharing.
      </p>
      {notifications.loaded && notifications.help && !notifications.enabled && (
        <button
          className="driver-button secondary"
          disabled={pending}
          onClick={notifications.refresh}
        >
          Check setup again
        </button>
      )}
      {tracking.error && (
        <p className="tracking-error" role="alert">
          {tracking.error}
        </p>
      )}
      <button
        className="driver-button primary"
        disabled={
          pending ||
          !notifications.loaded ||
          (!notifications.enabled && !notifications.canEnable)
        }
        onClick={async () => {
          if (running.current) return;
          running.current = true;
          try {
            if (
              await prepareDriverOnline({
                notificationsEnabled:
                  notifications.enabled &&
                  typeof Notification !== "undefined" &&
                  Notification.permission === "granted",
                enableNotifications: notifications.enable,
                startLocation: tracking.start,
                onStage: setStage,
              })
            )
              onReady();
          } finally {
            running.current = false;
            setStage(null);
          }
        }}
      >
        {pending ? (
          <LoaderCircle size={19} className="spin" />
        ) : (
          <LocateFixed size={19} />
        )}
        {stage === "notifications"
          ? "Enabling notifications…"
          : stage === "location"
            ? "Finding your location…"
            : !notifications.loaded
              ? "Checking this phone…"
              : "Enable & go online"}
      </button>
      <button
        className="driver-button secondary"
        disabled={pending}
        onClick={() => void onClose()}
      >
        Stay offline
      </button>
    </dialog>
  );
}
