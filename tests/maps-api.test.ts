import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/maps/route";
import { getDemoStore, demoUsers } from "../src/lib/demo";
import { liveConfigured } from "../src/lib/supabase";
import { branchCoordinates } from "../src/lib/locations";

test("map API sends only the permitted area before acceptance and exact coordinates after; rejects other deliveries", async () => {
  assert.equal(
    liveConfigured,
    false,
    "API integration test must run without live environment credentials",
  );
  const driver = demoUsers.find((u) => u.role === "driver")!;
  const offer = getDemoStore()
    .snapshot(driver)
    .orders.find((o) => o.status === "awaiting_driver")!;
  const pickup = branchCoordinates(
    getDemoStore().branches.find((b) => b.id === offer.branch_id),
  )!;
  const exact = getDemoStore().orders.find((o) => o.id === offer.id)!.details!;
  const originalFetch = globalThis.fetch,
    originalKey = process.env.GEOAPIFY_API_KEY;
  const waypoints: string[] = [];
  process.env.GEOAPIFY_API_KEY = "fixture-key-never-sent-to-a-real-service";
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.geoapify.com");
    if (url.pathname === "/v1/geocode/search") {
      assert.equal(
        url.searchParams.get("text"),
        "Demo street, building 12, Madinah",
      );
      assert.equal(url.searchParams.get("filter"), "countrycode:sa");
      assert.equal(
        url.searchParams.get("bias"),
        `proximity:${pickup.longitude},${pickup.latitude}`,
      );
      assert.equal(url.searchParams.has("customer_name"), false);
      return Response.json({
        results: [
          {
            lat: 24.49,
            lon: 39.59,
            formatted: "Demo street, building 12, Madinah",
            suburb: "Demo district",
          },
        ],
      });
    }
    if (url.pathname === "/v1/geocode/reverse") {
      assert.equal(url.searchParams.get("lat"), "24.49");
      assert.equal(url.searchParams.get("lon"), "39.59");
      return Response.json({
        results: [
          {
            lat: 24.4901,
            lon: 39.5901,
            formatted: "Demo street, Madinah",
            city: "Madinah",
          },
        ],
      });
    }
    assert.equal(url.pathname, "/v1/routing");
    const value = url.searchParams.get("waypoints")!;
    waypoints.push(value);
    const coordinates = value
      .split("|")
      .map((p) => p.split(",").map(Number).reverse());
    return Response.json({
      features: [
        {
          properties: { distance: 3200, time: 540 },
          geometry: { type: "LineString", coordinates },
        },
      ],
    });
  };
  const call = (body: object, id = driver.id) =>
    POST(
      new NextRequest("http://localhost/api/maps", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-demo-user": id },
        body: JSON.stringify(body),
      }),
    );
  try {
    const manager = demoUsers.find((u) => u.role === "manager")!;
    const search = await call(
      {
        action: "search",
        query: "Demo street, building 12, Madinah",
        near: pickup,
      },
      manager.id,
    );
    assert.equal(search.status, 200);
    assert.deepEqual((await search.json()).results[0], {
      latitude: 24.49,
      longitude: 39.59,
      address: "Demo street, building 12, Madinah",
      district: "Demo district",
    });
    const reverse = await call(
      { action: "reverse", point: { latitude: 24.49, longitude: 39.59 } },
      manager.id,
    );
    assert.equal(reverse.status, 200);
    assert.equal(
      (await reverse.json()).results[0].address,
      "Demo street, Madinah",
    );
    assert.equal(
      (await call({ action: "search", query: "x" }, manager.id)).status,
      400,
    );
    assert.equal(
      (
        await call(
          { action: "reverse", point: { latitude: 900, longitude: 39 } },
          manager.id,
        )
      ).status,
      400,
    );
    const before = await call({ action: "route", order_id: offer.id });
    assert.equal(before.status, 200);
    assert.equal((await before.json()).approximate, true);
    assert.equal(
      waypoints[0],
      `${pickup.latitude},${pickup.longitude}|${offer.delivery_area_latitude},${offer.delivery_area_longitude}`,
    );
    assert.equal(
      (await call({ action: "search", query: "Any address" })).status,
      403,
    );
    assert.equal(
      (await call({ action: "route", start: pickup, end: exact })).status,
      403,
    );
    assert.equal(
      (await call({ action: "route", order_id: "unavailable-order" })).status,
      403,
    );
    assert.equal(
      (await call({ action: "config" }, "unknown-user")).status,
      401,
    );
    getDemoStore().command(driver, { action: "accept", order_id: offer.id });
    const after = await call({ action: "route", order_id: offer.id });
    assert.equal(after.status, 200);
    assert.equal((await after.json()).approximate, false);
    assert.equal(
      waypoints[1],
      `${pickup.latitude},${pickup.longitude}|${exact.latitude},${exact.longitude}`,
    );
    delete process.env.GEOAPIFY_API_KEY;
    const missing = await call({ action: "route", order_id: offer.id });
    assert.equal(missing.status, 503);
    assert.equal((await missing.json()).code, "MAPS_NOT_CONFIGURED");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEOAPIFY_API_KEY;
    else process.env.GEOAPIFY_API_KEY = originalKey;
  }
});
