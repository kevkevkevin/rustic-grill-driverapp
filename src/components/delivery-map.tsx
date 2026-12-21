"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { LocateFixed, MapPin, Navigation, Route, Store } from "lucide-react";
import {
  AREA_RADIUS_METRES,
  isMapPoint,
  orderDestination,
  pickupToDeliveryUrl,
  routeSummary,
  type MapPoint,
  type RoadRoute,
} from "@/lib/maps";
import { mapsRequest } from "@/lib/maps-client";
import { branchCoordinates } from "@/lib/locations";
import type { Branch, Order } from "@/lib/types";
import {
  activeDelivery,
  locationAge,
  trackingFreshness,
  type DriverLocation,
} from "@/lib/tracking";

type MapProps = {
  pickup: MapPoint;
  destination?: MapPoint | null;
  route?: RoadRoute | null;
  approximate?: boolean;
  onPick?: (point: MapPoint) => void;
  label?: string;
  driverLocation?: DriverLocation | null;
  driverStale?: boolean;
};

export function DeliveryMap({
  pickup,
  destination,
  route,
  approximate = false,
  onPick,
  label = "Delivery map",
  driverLocation,
  driverStale = false,
}: MapProps) {
  const container = useRef<HTMLDivElement>(null),
    map = useRef<Leaflet.Map | null>(null);
  const library = useRef<typeof Leaflet | null>(null),
    layers = useRef<Leaflet.LayerGroup | null>(null);
  const driverLayers = useRef<Leaflet.LayerGroup | null>(null);
  const driverVisible = useRef(false);
  const latestDriver = useRef(driverLocation);
  latestDriver.current = driverLocation;
  const pick = useRef(onPick),
    fitKey = useRef("");
  const [ready, setReady] = useState(false),
    [error, setError] = useState("");
  pick.current = onPick;
  const initial = useRef(pickup);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    import("leaflet")
      .then((L) => {
        if (disposed || !container.current) return;
        library.current = L;
        const m = L.map(container.current, {
          scrollWheelZoom: false,
          zoomControl: true,
          dragging: true,
          // Avoid queued zoom-transition callbacks after a driver switches tabs.
          zoomAnimation: false,
          fadeAnimation: false,
          markerZoomAnimation: false,
        }).setView([initial.current.latitude, initial.current.longitude], 13);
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
              "Map tiles could not load. Check your connection or open Google Maps.",
            ),
          )
          .addTo(m);
        layers.current = L.layerGroup().addTo(m);
        driverLayers.current = L.layerGroup().addTo(m);
        m.on("click", (e: Leaflet.LeafletMouseEvent) =>
          pick.current?.({ latitude: e.latlng.lat, longitude: e.latlng.lng }),
        );
        observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(container.current);
        setReady(true);
      })
      .catch(() =>
        setError("The map could not load. Please refresh the page."),
      );
    return () => {
      disposed = true;
      observer?.disconnect();
      map.current?.stop();
      map.current?.remove();
      map.current = null;
      layers.current = null;
      driverLayers.current = null;
    };
  }, []);

  const lat = destination?.latitude,
    lon = destination?.longitude;
  useEffect(() => {
    const L = library.current,
      m = map.current,
      group = layers.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    const icon = (kind: "pickup" | "delivery") =>
      L.divIcon({
        className: `rustic-map-pin ${kind}`,
        html: `<span>${kind === "pickup" ? "P" : "D"}</span>`,
        iconSize: [32, 38],
        iconAnchor: [16, 38],
      });
    const bounds = L.latLngBounds([[pickup.latitude, pickup.longitude]]);
    L.marker([pickup.latitude, pickup.longitude], {
      icon: icon("pickup"),
      title: "Restaurant pickup",
    })
      .bindTooltip("Restaurant pickup")
      .addTo(group);
    if (lat != null && lon != null) {
      if (approximate) {
        const area = L.circle([lat, lon], {
          radius: AREA_RADIUS_METRES,
          color: "#a31c20",
          fillColor: "#a31c20",
          fillOpacity: 0.13,
          weight: 2,
        });
        area.bindTooltip("Approximate delivery area").addTo(group);
        bounds.extend(area.getBounds());
      } else {
        const marker = L.marker([lat, lon], {
          icon: icon("delivery"),
          title: onPick ? "Drag delivery pin" : "Customer delivery",
          draggable: !!onPick,
        })
          .bindTooltip(
            onPick ? "Drag to adjust the delivery pin" : "Customer delivery",
          )
          .addTo(group);
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          pick.current?.({ latitude: p.lat, longitude: p.lng });
        });
        bounds.extend([lat, lon]);
      }
    }
    if (route) {
      const points: Leaflet.LatLngTuple[] = route.points.map((p) => [
        p.latitude,
        p.longitude,
      ]);
      L.polyline(points, {
        color: "#fff",
        weight: 8,
        opacity: 0.95,
        interactive: false,
      }).addTo(group);
      L.polyline(points, {
        color: "#a31c20",
        weight: 5,
        opacity: 0.95,
        interactive: false,
      }).addTo(group);
      points.forEach((p) => bounds.extend(p));
    }
    if (isMapPoint(latestDriver.current))
      bounds.extend([
        latestDriver.current.latitude,
        latestDriver.current.longitude,
      ]);
    const key = `${pickup.latitude},${pickup.longitude}:${lat},${lon}:${route ? "route" : "pins"}`;
    if (fitKey.current !== key) {
      fitKey.current = key;
      if (lat != null && lon != null)
        m.fitBounds(bounds, { padding: [35, 35], maxZoom: 16 });
      else m.setView([pickup.latitude, pickup.longitude], 13);
    }
  }, [
    ready,
    pickup.latitude,
    pickup.longitude,
    lat,
    lon,
    approximate,
    onPick,
    route,
  ]);

  const driverLat = driverLocation?.latitude,
    driverLon = driverLocation?.longitude,
    accuracy = driverLocation?.accuracy;
  useEffect(() => {
    const L = library.current,
      m = map.current,
      group = driverLayers.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    if (driverLat == null || driverLon == null) {
      driverVisible.current = false;
      return;
    }
    const color = driverStale ? "#72767c" : "#2563eb";
    L.circle([driverLat, driverLon], {
      radius: accuracy ?? 0,
      weight: 1,
      color,
      fillColor: color,
      fillOpacity: 0.09,
      interactive: false,
    }).addTo(group);
    L.marker([driverLat, driverLon], {
      title: driverStale
        ? "Driver last known location"
        : "Driver live location",
      zIndexOffset: 1000,
      icon: L.divIcon({
        className: `rustic-driver-pin ${driverStale ? "stale" : ""}`,
        html: '<span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 18-8-4-8 4z" fill="currentColor"/></svg></span>',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      }),
    })
      .bindTooltip(
        driverStale
          ? "Driver · last known position"
          : "Driver · latest GPS position",
      )
      .addTo(group);
    if (
      !driverVisible.current &&
      !m.getBounds().contains([driverLat, driverLon])
    )
      m.fitBounds(m.getBounds().extend([driverLat, driverLon]), {
        padding: [25, 25],
        maxZoom: 16,
      });
    driverVisible.current = true;
  }, [ready, driverLat, driverLon, accuracy, driverStale]);

  return (
    <div className={`rustic-map ${onPick ? "editable" : ""}`}>
      <div
        ref={container}
        className="rustic-map-canvas"
        role="region"
        aria-label={label}
      />
      {!ready && !error && (
        <span className="map-loading" role="status">
          Loading map…
        </span>
      )}
      {onPick && (
        <button
          type="button"
          className="map-place-center"
          disabled={!ready}
          onClick={() => {
            const p = map.current?.getCenter();
            if (p) onPick({ latitude: p.lat, longitude: p.lng });
          }}
        >
          <MapPin size={16} /> Place pin at map center
        </button>
      )}
      {driverLat != null && driverLon != null && (
        <button
          type="button"
          className="map-center-driver"
          onClick={() => map.current?.setView([driverLat, driverLon], 15)}
        >
          <LocateFixed size={16} /> Show driver
        </button>
      )}
      {error && (
        <p className="map-error" role="status">
          {error}
        </p>
      )}
    </div>
  );
}

export function OrderRouteMap({
  order,
  branch,
  driverLocation,
  showTracking = false,
  trackingError,
  trackingNow,
}: {
  order: Order;
  branch?: Branch;
  driverLocation?: DriverLocation | null;
  showTracking?: boolean;
  trackingError?: string;
  trackingNow?: number;
}) {
  const [now, setNow] = useState(Date.now());
  const tracking = showTracking || !!driverLocation;
  useEffect(() => {
    if (!tracking) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [tracking]);
  const clock = Math.max(now, trackingNow ?? 0);
  const location =
    activeDelivery(order) &&
    driverLocation?.order_id === order.id &&
    driverLocation.driver_id === order.driver_id
      ? driverLocation
      : null;
  const freshness = trackingFreshness(location, clock);
  const visibleLocation =
    location && isMapPoint(location) && freshness !== "expired"
      ? location
      : null;
  const pickup = branchCoordinates(branch),
    destination = orderDestination(order);
  const approximate = !isMapPoint(order.details);
  const key = `${order.id}:${pickup?.latitude},${pickup?.longitude}:${destination?.latitude},${destination?.longitude}:${approximate}`;
  const [result, setResult] = useState<{
    key: string;
    route?: RoadRoute;
    error?: string;
  } | null>(null);
  const current = result?.key === key ? result : null;
  useEffect(() => {
    if (!pickup || !destination) return;
    const controller = new AbortController();
    mapsRequest<{ route: RoadRoute }>(
      { action: "route", order_id: order.id },
      controller.signal,
    )
      .then((data) => setResult({ key, route: data.route }))
      .catch((e) => {
        if (!controller.signal.aborted) setResult({ key, error: e.message });
      });
    return () => controller.abort();
    // Coordinates and privacy state in the key prevent polling from refetching.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, order.id]);
  if (!pickup)
    return <p className="map-notice">No restaurant pickup pin is available.</p>;
  return (
    <section
      className={`order-route-map ${approximate ? "approximate" : "exact"}`}
      aria-label={
        approximate ? "Delivery area preview" : "Pickup to delivery route"
      }
    >
      <div className="map-heading">
        <Route size={18} />
        <strong>{approximate ? "Delivery area" : "Pickup → customer"}</strong>
        {current?.route && (
          <span>
            {approximate ? "~ " : ""}
            {routeSummary(current.route)}
          </span>
        )}
      </div>
      <DeliveryMap
        pickup={pickup}
        destination={destination}
        approximate={approximate}
        route={current?.route}
        driverLocation={visibleLocation}
        driverStale={freshness !== "live" || !!trackingError}
      />
      <div className="map-legend">
        <span>
          <Store size={14} /> Restaurant
        </span>
        <span>
          <MapPin size={14} />
          {approximate ? "Approximate area" : "Customer pin"}
        </span>
      </div>
      {showTracking && (
        <div
          className={`map-tracking-status ${freshness === "live" && !trackingError ? "live" : ""}`}
          role="status"
        >
          <LocateFixed size={17} />
          <span>
            <strong>
              {visibleLocation
                ? `${freshness === "live" && !trackingError ? "Driver live" : "Last known position"} · ${locationAge(visibleLocation, clock)}`
                : location
                  ? "Waiting for the driver’s GPS signal"
                  : "Driver location is not sharing"}
            </strong>
            <small>
              {visibleLocation
                ? `GPS accuracy ±${Math.round(visibleLocation.accuracy ?? 0)} m${freshness !== "live" ? " · Signal is stale" : ""}`
                : "The driver can enable sharing from their active delivery."}
            </small>
            {trackingError && <small>{trackingError}</small>}
          </span>
        </div>
      )}
      {!destination ? (
        <p className="map-notice">
          No delivery pin was saved. Check the written address before
          travelling.
        </p>
      ) : (
        <p className="map-notice">
          {approximate
            ? "Shaded area hides the exact pin. Any route estimate ends at the area center. Exact route unlocks after acceptance."
            : "Driving estimate from the restaurant. Excludes preparation time and live traffic."}
        </p>
      )}
      {destination && !current && (
        <p className="map-notice" role="status">
          Finding a driving route…
        </p>
      )}
      {current?.error && (
        <p className="map-notice" role="status">
          {current.error}
        </p>
      )}
      {current?.route && (
        <p className="map-attribution">
          Route by{" "}
          <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">
            Geoapify
          </a>{" "}
          · OpenStreetMap
        </p>
      )}
      {!approximate && destination && (
        <a
          className="map-directions"
          href={pickupToDeliveryUrl(pickup, destination)}
          target="_blank"
          rel="noreferrer"
        >
          <Navigation size={17} /> Open full route in Google Maps
        </a>
      )}
    </section>
  );
}
