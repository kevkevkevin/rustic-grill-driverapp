import type { Order } from "./types";

export type MapPoint = { latitude: number; longitude: number };
export type AddressResult = MapPoint & { address: string; district: string };
export type RoadRoute = {
  points: MapPoint[];
  distance: number;
  duration: number;
};
export const AREA_RADIUS_METRES = 1600;

export function isMapPoint(value: unknown): value is MapPoint {
  if (!value || typeof value !== "object") return false;
  const p = value as MapPoint;
  return (
    Number.isFinite(p.latitude) &&
    Math.abs(p.latitude) <= 90 &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.longitude) <= 180
  );
}

// A ~2 km grid. Never expose the exact customer pin in an unclaimed offer.
export function deliveryArea(point: unknown): MapPoint | null {
  if (!isMapPoint(point)) return null;
  const center = (n: number, bound: number) =>
    Number(
      Math.min(
        bound - 0.01,
        Math.max(-bound + 0.01, (Math.floor(n * 50) + 0.5) / 50),
      ).toFixed(2),
    );
  return {
    latitude: center(point.latitude, 90),
    longitude: center(point.longitude, 180),
  };
}

export function orderDestination(order: Order): MapPoint | null {
  if (isMapPoint(order.details)) return order.details;
  const point = {
    latitude: order.delivery_area_latitude,
    longitude: order.delivery_area_longitude,
  };
  return isMapPoint(point) ? point : null;
}

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

export function parseAddresses(payload: unknown): AddressResult[] {
  const rows = record(payload).results;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 5).flatMap((row) => {
    const r = record(row);
    const point = { latitude: r.lat, longitude: r.lon };
    if (!isMapPoint(point) || typeof r.formatted !== "string") return [];
    return [
      {
        ...point,
        address: r.formatted.slice(0, 500),
        district: String(
          r.suburb || r.district || r.city || r.county || "",
        ).slice(0, 100),
      },
    ];
  });
}

export function parseRoadRoute(payload: unknown): RoadRoute {
  const features = record(payload).features;
  const feature = record(Array.isArray(features) ? features[0] : null);
  const geometry = record(feature.geometry),
    props = record(feature.properties);
  const lines =
    geometry.type === "MultiLineString"
      ? geometry.coordinates
      : geometry.type === "LineString"
        ? [geometry.coordinates]
        : [];
  const rawPoints = (Array.isArray(lines) ? lines : []).flatMap((line) =>
    (Array.isArray(line) ? line : []).map((pair) => ({
      latitude: Array.isArray(pair) ? pair[1] : undefined,
      longitude: Array.isArray(pair) ? pair[0] : undefined,
    })),
  );
  if (!rawPoints.every(isMapPoint))
    throw new Error(
      "No driving route was found. Open Google Maps for directions.",
    );
  const points = rawPoints as MapPoint[];
  if (
    points.length < 2 ||
    points.length > 100000 ||
    typeof props.distance !== "number" ||
    !Number.isFinite(props.distance) ||
    props.distance < 0 ||
    typeof props.time !== "number" ||
    !Number.isFinite(props.time) ||
    props.time < 0
  )
    throw new Error(
      "No driving route was found. Open Google Maps for directions.",
    );
  return { points, distance: props.distance, duration: props.time };
}

export function routeSummary(route: RoadRoute) {
  return `${(route.distance / 1000).toFixed(1)} km · ${Math.max(1, Math.round(route.duration / 60))} min`;
}

export function pickupToDeliveryUrl(pickup: MapPoint, destination: MapPoint) {
  return `https://www.google.com/maps/dir/?api=1&origin=${pickup.latitude},${pickup.longitude}&destination=${destination.latitude},${destination.longitude}&travelmode=driving`;
}
