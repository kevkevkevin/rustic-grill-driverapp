"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { LocateFixed, Radio } from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import { branchCoordinates } from "@/lib/locations";
import { isMapPoint } from "@/lib/maps";
import { locationAge, trackingFreshness } from "@/lib/tracking";
import type { OnlineLocation } from "@/lib/online-location";
import type { Branch, Driver } from "@/lib/types";

export function OnlineDriverMap({
  drivers,
  branches,
}: {
  drivers: Driver[];
  branches: Branch[];
}) {
  const [locations, setLocations] = useState<OnlineLocation[]>([]);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false,
      running = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (disposed || running || document.visibilityState === "hidden") return;
      running = true;
      try {
        const data = await apiRequest<{ locations: OnlineLocation[] }>(
          "/api/presence",
          undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        );
        if (!disposed) {
          setLocations(data.locations);
          setError("");
          setNow(Date.now());
        }
      } catch {
        if (!disposed) {
          setError(
            "Location updates could not refresh. Check your connection.",
          );
          setNow(Date.now());
        }
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = setInterval(() => {
      setNow(Date.now());
      void refresh();
    }, 5000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const online = drivers.filter((d) => d.online && d.approval === "approved");
  const points = locations.filter(
    (p) =>
      online.some((d) => d.id === p.driver_id) &&
      isMapPoint(p) &&
      trackingFreshness(p, now) !== "expired",
  );
  const live = points.filter(
    (p) => trackingFreshness(p, now) === "live",
  ).length;
  return (
    <section
      className="panel online-driver-panel"
      aria-label="Online driver locations"
    >
      <div className="panel-header">
        <div>
          <h2>
            <LocateFixed size={19} /> Online driver locations
          </h2>
          <p>
            {live} live · {online.length} online
          </p>
        </div>
        <span className="online-map-refresh">
          <Radio size={14} /> Updates every 5s
        </span>
      </div>
      <FleetMap
        points={points}
        drivers={online}
        branches={branches}
        now={now}
      />
      {error && (
        <p className="map-error" role="status">
          {error}
        </p>
      )}
      {!online.length ? (
        <p className="online-map-empty">
          Online drivers appear here after enabling location.
        </p>
      ) : (
        <div className="online-location-list">
          {online.map((driver) => {
            const point = points.find((p) => p.driver_id === driver.id);
            const live = point && trackingFreshness(point, now) === "live";
            return (
              <div key={driver.id}>
                <span
                  className={`online-location-dot ${live ? "live" : point ? "stale" : ""}`}
                />
                <strong>{driver.name}</strong>
                <span>
                  {point
                    ? `${live ? "Live" : "Last seen"} · ${locationAge(point, now)} · ±${Math.round(point.accuracy ?? 0)} m`
                    : "Location unavailable · ask driver to enable location"}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="online-map-note">
        Drivers share while online. A last-seen marker means GPS updates have
        paused; points disappear after 5 minutes without an update.
      </p>
    </section>
  );
}

function FleetMap({
  points,
  drivers,
  branches,
  now,
}: {
  points: OnlineLocation[];
  drivers: Driver[];
  branches: Branch[];
  now: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layers = useRef<Leaflet.LayerGroup | null>(null);
  const library = useRef<typeof Leaflet | null>(null);
  const fitted = useRef("");
  const initial = useRef(
    branches.map(branchCoordinates).find(isMapPoint) ?? {
      latitude: 24.4885,
      longitude: 39.5838,
    },
  );
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    import("leaflet")
      .then((L) => {
        if (disposed || !container.current) return;
        library.current = L;
        const m = L.map(container.current, {
          scrollWheelZoom: false,
          zoomAnimation: false,
          fadeAnimation: false,
          markerZoomAnimation: false,
        }).setView([initial.current.latitude, initial.current.longitude], 12);
        map.current = m;
        L.tileLayer(
          process.env.NEXT_PUBLIC_MAP_TILE_URL ||
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
          },
        )
          .on("tileerror", () =>
            setError(
              "Map tiles could not load. Driver update times are still shown below.",
            ),
          )
          .addTo(m);
        layers.current = L.layerGroup().addTo(m);
        observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(container.current);
        setReady(true);
      })
      .catch(() => setError("The map could not load. Refresh and try again."));
    return () => {
      disposed = true;
      observer?.disconnect();
      map.current?.stop();
      map.current?.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const L = library.current,
      m = map.current,
      group = layers.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    const bounds = L.latLngBounds([]);
    for (const branch of branches) {
      const p = branchCoordinates(branch);
      if (!p) continue;
      const label = document.createElement("span");
      label.textContent = `Rustic Grill · ${branch.name}`;
      L.marker([p.latitude, p.longitude], {
        icon: L.divIcon({
          className: "rustic-map-pin pickup",
          html: "<span>P</span>",
          iconSize: [32, 38],
          iconAnchor: [16, 38],
        }),
      })
        .bindTooltip(label)
        .addTo(group);
    }
    for (const point of points) {
      if (!isMapPoint(point)) continue;
      const live = trackingFreshness(point, now) === "live";
      const name =
        drivers.find((d) => d.id === point.driver_id)?.name ?? "Driver";
      const label = document.createElement("span");
      label.textContent = `${name} · ${live ? "Live" : "Last seen"} · ${locationAge(point, now)}`;
      L.circleMarker([point.latitude, point.longitude], {
        radius: 10,
        color: "#fff",
        weight: 3,
        fillColor: live ? "#16815b" : "#b77717",
        fillOpacity: 1,
      })
        .bindTooltip(label, {
          permanent: true,
          direction: "top",
          offset: [0, -9],
        })
        .addTo(group);
      bounds.extend([point.latitude, point.longitude]);
    }
    const key = points
      .map((p) => p.driver_id)
      .sort()
      .join(",");
    if (key && fitted.current !== key && bounds.isValid()) {
      m.fitBounds(bounds, { padding: [65, 65], maxZoom: 14, animate: false });
      fitted.current = key;
    }
    if (!key) fitted.current = "";
  }, [ready, points, drivers, branches, now]);
  return (
    <div className="rustic-map">
      <div
        ref={container}
        className="rustic-map-canvas online-fleet-map"
        role="region"
        aria-label="Map of online drivers"
      />
      {!ready && !error && (
        <span className="map-loading" role="status">
          Loading driver map…
        </span>
      )}
      {error && (
        <p className="map-error" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
