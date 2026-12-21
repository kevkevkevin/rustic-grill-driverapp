"use client";
import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/client-api";
import { activeDelivery, type DriverLocation } from "@/lib/tracking";
import type { Branch, Order } from "@/lib/types";
import { OrderRouteMap } from "./delivery-map";

export function StaffDeliveryMap({
  order,
  branch,
}: {
  order: Order;
  branch?: Branch;
}) {
  const active = activeDelivery(order);
  const key = `${order.id}:${order.driver_id}:${active}`;
  const [result, setResult] = useState<{
    key: string;
    location: DriverLocation | null;
    error: string;
    now: number;
  } | null>(null);
  const current = result?.key === key ? result : null;
  useEffect(() => {
    if (!active) return;
    let disposed = false,
      running = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (running || disposed) return;
      if (document.visibilityState === "hidden") return;
      running = true;
      try {
        const data = await apiRequest<{ location: DriverLocation | null }>(
          `/api/tracking?order_id=${encodeURIComponent(order.id)}`,
          undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        );
        if (!disposed)
          setResult({
            key,
            location: data.location,
            error: "",
            now: Date.now(),
          });
      } catch {
        if (!disposed)
          setResult((previous) => ({
            key,
            location: previous?.key === key ? previous.location : null,
            error: "Location updates could not refresh. Check your connection.",
            now: Date.now(),
          }));
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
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
  }, [key, order.id, active]);
  return (
    <OrderRouteMap
      order={order}
      branch={branch}
      driverLocation={current?.location}
      showTracking={!!active}
      trackingError={current?.error}
      trackingNow={current?.now}
    />
  );
}
