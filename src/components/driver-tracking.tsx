"use client";

import { useEffect, useRef, useState } from "react";
import { LocateFixed, LoaderCircle, Radio } from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import {
  emptySharing,
  LocationPublisher,
  type SharingState,
} from "@/lib/location-publisher";
import { locationAge, trackingFreshness } from "@/lib/tracking";
import { requestLocation } from "@/lib/online-location";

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
}: {
  tracking: DriverTracking;
  onEnable: () => void;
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
  onClose,
}: {
  open: boolean;
  tracking: DriverTracking;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending =
    tracking.status === "starting" || tracking.status === "stopping";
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
      <h2 id="online-location-title">Turn on location to go online</h2>
      <p>
        Your admin and branch managers can see your current location while
        you’re online, even before you accept an order.
      </p>
      <p className="location-prompt-note">
        Turn on your phone’s location services and allow location for Rustic.
        Keep the app open for updates. Going offline stops sharing.
      </p>
      {tracking.error && (
        <p className="tracking-error" role="alert">
          {tracking.error}
        </p>
      )}
      <button
        className="driver-button primary"
        disabled={pending}
        onClick={async () => {
          if (await tracking.start()) onClose();
        }}
      >
        {pending ? (
          <LoaderCircle size={19} className="spin" />
        ) : (
          <LocateFixed size={19} />
        )}
        {pending ? "Finding your location…" : "Enable location & go online"}
      </button>
      <button
        className="driver-button secondary"
        disabled={pending}
        onClick={onClose}
      >
        Close
      </button>
    </dialog>
  );
}
