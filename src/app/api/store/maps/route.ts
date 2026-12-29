import { NextRequest, NextResponse } from "next/server";
import { parseAddresses, parseRoadRoute, isMapPoint } from "@/lib/maps";
import { BRANCH_LOCATIONS } from "@/lib/locations";
import { customerContext } from "@/lib/customer-context";
import { demoCommerce } from "@/lib/demo-commerce";
import { cityBranch, type City } from "@/lib/store-types";
export const dynamic = "force-dynamic";
const cache = new Map<string, { until: number; data: unknown }>();
const limits = new Map<string, { start: number; count: number }>();
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return NextResponse.json(
        { error: "Cross-site requests are not allowed." },
        { status: 403 },
      );
    const body = await req.json();
    if (!["search", "reverse", "route"].includes(body?.action))
      throw new Error("Choose a map action.");
    const key = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
    const now = Date.now();
    let limit = limits.get(key);
    if (!limit || now - limit.start > 60000) {
      limit = { start: now, count: 0 };
      limits.set(key, limit);
    }
    if (++limit.count > 30)
      throw new Error("Please wait a moment before searching again.");
    if (limits.size > 2000) limits.delete(limits.keys().next().value!);
    if (!process.env.GEOAPIFY_API_KEY)
      throw new Error(
        "Map search is unavailable. Enter the address and drop a pin.",
      );
    let path = "geocode/search";
    const params: Record<string, string> = {};
    if (body.action === "search") {
      if (
        typeof body.query !== "string" ||
        body.query.trim().length < 3 ||
        body.query.length > 500 ||
        !["madinah", "makkah"].includes(body.city)
      )
        throw new Error("Enter an address and choose your city.");
      const branch = BRANCH_LOCATIONS.find(
        (b) => b.id === cityBranch[body.city as City],
      )!;
      Object.assign(params, {
        text: body.query.trim(),
        filter: "countrycode:sa",
        limit: "5",
        format: "json",
        bias: `proximity:${branch.longitude},${branch.latitude}`,
      });
    } else if (body.action === "reverse") {
      if (!isMapPoint(body.point))
        throw new Error("Choose a valid delivery pin.");
      path = "geocode/reverse";
      Object.assign(params, {
        lat: String(body.point.latitude),
        lon: String(body.point.longitude),
        format: "json",
      });
    } else {
      const { db, id } = await customerContext(req);
      let pickup, destination;
      if (db) {
        const result = await db.rpc("customer_tracking", {
          target_order: body.order_id,
        });
        if (result.error) throw new Error(result.error.message);
        ({ pickup, destination } = result.data);
      } else {
        const order = demoCommerce
          .snapshot(id)
          .orders.find((o) => o.id === body.order_id);
        if (!order) throw new Error("Choose your own order.");
        const b = BRANCH_LOCATIONS.find(
          (b) => b.id === cityBranch[order.city],
        )!;
        pickup = { latitude: b.latitude, longitude: b.longitude };
        destination = {
          latitude: order.details.latitude,
          longitude: order.details.longitude,
        };
      }
      if (!isMapPoint(pickup) || !isMapPoint(destination))
        throw new Error("No delivery pin is available.");
      path = "routing";
      Object.assign(params, {
        waypoints: `${pickup.latitude},${pickup.longitude}|${destination.latitude},${destination.longitude}`,
        mode: "drive",
        units: "metric",
      });
    }
    const url = new URL("https://api.geoapify.com/v1/" + path);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const cacheKey = url.href;
    const old = cache.get(cacheKey);
    if (old && old.until > now)
      return NextResponse.json(old.data, {
        headers: { "Cache-Control": "private, no-store" },
      });
    url.searchParams.set("apiKey", process.env.GEOAPIFY_API_KEY);
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok)
      throw new Error("The map service is unavailable. Please try again.");
    const payload = await response.json();
    const data =
      body.action === "search" || body.action === "reverse"
        ? { results: parseAddresses(payload) }
        : { route: parseRoadRoute(payload) };
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    cache.set(cacheKey, { until: now + 900000, data });
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Map unavailable.";
    return NextResponse.json(
      { error: message },
      { status: message.includes("Sign in") ? 401 : 400 },
    );
  }
}
