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

export function useDriverTracking(orderId: string | null, driverId: string) {
  const publisher = useRef<LocationPublisher | null>(null);
  const [state, setState] = useState<SharingState>(emptySharing);
  const [scope, setScope] = useState("");
  const key = `${driverId}:${orderId}`;
  useEffect(() => {
    setState(emptySharing);
    setScope(key);
    if (!orderId) return;
    const geo = navigator.geolocation;
    if (!geo || !window.isSecureContext) {
      setState({
        ...emptySharing,
        status: "error",
        error:
          "Location services are unavailable. Open the secure app link (HTTPS) and enable device location.",
      });
      return;
    }
    const p = new LocationPublisher(
      orderId,
      driverId,
      geo,
      (input) => apiRequest("/api/tracking", input),
      setState,
    );
    publisher.current = p;
    return () => {
      p.dispose();
      if (publisher.current === p) publisher.current = null;
    };
  }, [orderId, driverId, key]);
  return {
    ...(scope === key ? state : emptySharing),
    start: () => publisher.current?.start(),
    stop: () => publisher.current?.stop(),
  };
}
export type DriverTracking = ReturnType<typeof useDriverTracking>;

export function DriverTrackingPanel({
  tracking,
}: {
  tracking: DriverTracking;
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
                : "Share your delivery location"}
          </strong>
          <small>
            {tracking.location
              ? `Last shared ${locationAge(tracking.location, now)} · ±${Math.round(tracking.location.accuracy ?? 0)} m`
              : "Visible to your admin and branch manager during this delivery."}
          </small>
        </span>
      </div>
      <p>
        Keep this app open and allow location access. Sharing stops when this
        delivery ends. After reloading, tap Share again.
      </p>
      {tracking.error && (
        <p className="tracking-error" role="status">
          {tracking.error}
        </p>
      )}
      <button
        className={`driver-button ${active ? "secondary" : "primary"}`}
        disabled={waiting}
        onClick={() => (active ? void tracking.stop() : void tracking.start())}
      >
        {waiting ? (
          <LoaderCircle size={18} className="spin" />
        ) : (
          <Radio size={18} />
        )}
        {active ? "Stop sharing location" : "Share live location"}
      </button>
    </section>
  );
}
