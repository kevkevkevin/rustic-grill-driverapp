import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/store/maps/route";
test("customer pin lookup sends only coordinates, rejects invalid/cross-site input and returns an editable address", async () => {
  const fetch = globalThis.fetch,
    key = process.env.GEOAPIFY_API_KEY;
  let calls = 0;
  process.env.GEOAPIFY_API_KEY = "fixture-key";
  globalThis.fetch = async (input) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.geoapify.com");
    assert.equal(url.pathname, "/v1/geocode/reverse");
    assert.equal(url.searchParams.get("lat"), "24.49");
    assert.equal(url.searchParams.get("lon"), "39.59");
    assert.equal(url.searchParams.has("name"), false);
    assert.equal(url.searchParams.has("phone"), false);
    return Response.json({
      results: [
        {
          lat: 24.4901,
          lon: 39.5901,
          formatted: "Nearby street, Madinah",
          suburb: "Test district",
        },
      ],
    });
  };
  const call = (body: object, site = "same-origin") =>
    POST(
      new NextRequest("http://localhost/api/store/maps", {
        method: "POST",
        headers: { "Content-Type": "application/json", "sec-fetch-site": site },
        body: JSON.stringify(body),
      }),
    );
  try {
    assert.equal(
      (
        await call({
          action: "reverse",
          point: { latitude: 999, longitude: 39 },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          { action: "reverse", point: { latitude: 24.49, longitude: 39.59 } },
          "cross-site",
        )
      ).status,
      403,
    );
    const r = await call({
      action: "reverse",
      point: { latitude: 24.49, longitude: 39.59 },
      name: "Must not be sent",
      phone: "Must not be sent",
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await r.json()).results[0], {
      latitude: 24.4901,
      longitude: 39.5901,
      address: "Nearby street, Madinah",
      district: "Test district",
    });
    const cached = await call({
      action: "reverse",
      point: { latitude: 24.49, longitude: 39.59 },
    });
    assert.equal(cached.headers.get("cache-control"), "private, no-store");
    assert.equal(
      calls,
      1,
      "cached address lookup avoids repeated map-provider requests",
    );
  } finally {
    globalThis.fetch = fetch;
    if (key === undefined) delete process.env.GEOAPIFY_API_KEY;
    else process.env.GEOAPIFY_API_KEY = key;
  }
});
