import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
import { getDemoStore } from "@/lib/demo";
import { liveSnapshot } from "@/lib/live";
import { branchCoordinates } from "@/lib/locations";
import {
  isMapPoint,
  orderDestination,
  parseAddresses,
  parseRoadRoute,
  type MapPoint,
} from "@/lib/maps";

export const dynamic = "force-dynamic";
const limits = new Map<string, { start: number; count: number }>();
const cache = new Map<string, { until: number; value: unknown }>();
const configured = () => !!process.env.GEOAPIFY_API_KEY?.trim();
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function provider(
  path: string,
  params: Record<string, string>,
  parse: (v: unknown) => unknown,
) {
  const url = new URL(`https://api.geoapify.com/v1/${path}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const key = url.toString(); // Deliberately excludes the API key.
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.value;
  url.searchParams.set("apiKey", process.env.GEOAPIFY_API_KEY!);
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Error(
      "The map service could not be reached. Try again or use Google Maps.",
    );
  }
  if (!res.ok)
    throw new Error(
      res.status === 429
        ? "The map service is busy. Please try again shortly."
        : "The map service is unavailable. Check its API key and quota, or use Google Maps.",
    );
  const value = parse(await res.json());
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { until: Date.now() + 15 * 60 * 1000, value });
  return value;
}

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { user, db } = await requestContext(req);
    const body = await req.json();
    if (!body || typeof body.action !== "string")
      return reply({ error: "Choose a map action." }, 400);
    if (body.action === "config") return reply({ enabled: configured() });
    if (!["search", "reverse", "route"].includes(body.action))
      return reply({ error: "Unknown map action." }, 400);
    if (user.role === "driver" && body.action !== "route")
      return reply(
        { error: "Only branch staff can search customer addresses." },
        403,
      );
    let start: MapPoint | null = null,
      end: MapPoint | null = null,
      approximate = false;
    if (body.action === "route") {
      if (body.order_id) {
        // Resolve coordinates from the caller's RLS-protected snapshot, never a
        // private-details lookup with an elevated key or client-supplied pin.
        const snapshot = db
          ? await liveSnapshot(db, user)
          : getDemoStore().snapshot(user);
        const order = snapshot.orders.find((o) => o.id === body.order_id);
        if (!order)
          return reply(
            { error: "This delivery is no longer available to you." },
            403,
          );
        start = branchCoordinates(
          snapshot.branches.find((b) => b.id === order.branch_id),
        );
        end = orderDestination(order);
        approximate = !isMapPoint(order.details);
      } else {
        if (user.role === "driver")
          return reply({ error: "Choose an available delivery." }, 403);
        if (isMapPoint(body.start) && isMapPoint(body.end)) {
          start = body.start;
          end = body.end;
        }
      }
      if (!start || !end)
        return reply(
          { error: "No delivery pin has been saved for this order." },
          400,
        );
    }
    if (
      body.action === "search" &&
      (typeof body.query !== "string" ||
        body.query.trim().length < 3 ||
        body.query.length > 500)
    )
      return reply(
        {
          error: "Enter a street, district or full address (3–500 characters).",
        },
        400,
      );
    if (body.action === "reverse" && !isMapPoint(body.point))
      return reply({ error: "Choose a valid map pin." }, 400);
    if (!configured())
      return reply(
        {
          error:
            body.action === "route"
              ? "Road preview is unavailable. Open Google Maps for directions."
              : "Address search is unavailable. Type the address and drop a pin on the map.",
          code: "MAPS_NOT_CONFIGURED",
        },
        503,
      );
    const now = Date.now();
    if (limits.size > 1000)
      for (const [id, window] of limits)
        if (now - window.start >= 60000) limits.delete(id);
    const window = limits.get(user.id);
    if (window && now - window.start < 60000 && window.count >= 30)
      return reply(
        { error: "Please wait a minute before requesting more map results." },
        429,
      );
    limits.set(
      user.id,
      window && now - window.start < 60000
        ? { ...window, count: window.count + 1 }
        : { start: now, count: 1 },
    );
    if (body.action === "search") {
      const params: Record<string, string> = {
        text: body.query.trim(),
        filter: "countrycode:sa",
        limit: "5",
        format: "json",
      };
      if (isMapPoint(body.near))
        params.bias = `proximity:${body.near.longitude},${body.near.latitude}`;
      return reply({
        results: await provider("geocode/search", params, parseAddresses),
      });
    }
    if (body.action === "reverse")
      return reply({
        results: await provider(
          "geocode/reverse",
          {
            lat: String(body.point.latitude),
            lon: String(body.point.longitude),
            format: "json",
          },
          parseAddresses,
        ),
      });
    return reply({
      route: await provider(
        "routing",
        {
          waypoints: `${start!.latitude},${start!.longitude}|${end!.latitude},${end!.longitude}`,
          mode: "drive",
          units: "metric",
        },
        parseRoadRoute,
      ),
      approximate,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The map service is unavailable.";
    return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
  }
}
