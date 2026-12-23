import { isMapPoint } from "./maps";
import type { Order } from "./types";

export type DriverLocation = {
  order_id: string;
  driver_id: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  captured_at: string | null;
  received_at: string;
};
export type TrackingFix = {
  latitude: number;
  longitude: number;
  accuracy: number;
  captured_at: string;
};
export type TrackingCommand = {
  action: "start" | "stop" | "report";
  order_id: string;
  session_id?: string;
  fix?: TrackingFix;
};
export const activeDelivery = (o: Order) =>
  ["assigned", "arrived", "out_for_delivery"].includes(o.status) &&
  !!o.driver_id;
export function validTrackingFix(
  value: unknown,
  now = Date.now(),
): value is TrackingFix {
  if (!isMapPoint(value)) return false;
  const fix = value as TrackingFix,
    time = Date.parse(fix.captured_at);
  return (
    Number.isFinite(fix.accuracy) &&
    fix.accuracy >= 0 &&
    fix.accuracy <= 10000 &&
    Number.isFinite(time) &&
    time <= now + 30000 &&
    time >= now - 120000
  );
}
export function trackingFreshness(
  location: Omit<DriverLocation, "order_id"> | null | undefined,
  now = Date.now(),
) {
  if (!location?.captured_at || !isMapPoint(location))
    return "waiting" as const;
  const age = now - Date.parse(location.captured_at),
    receivedAge = now - Date.parse(location.received_at);
  if (
    !Number.isFinite(age) ||
    !Number.isFinite(receivedAge) ||
    age > 300000 ||
    receivedAge > 300000
  )
    return "expired" as const;
  return age > 30000 || receivedAge > 30000
    ? ("stale" as const)
    : ("live" as const);
}
export function locationAge(
  location: Omit<DriverLocation, "order_id">,
  now = Date.now(),
) {
  const seconds = Math.max(
    0,
    Math.floor(
      (now - Date.parse(location.captured_at ?? location.received_at)) / 1000,
    ),
  );
  return seconds < 60 ? `${seconds}s ago` : `${Math.floor(seconds / 60)}m ago`;
}
