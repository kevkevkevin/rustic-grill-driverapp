import test from "node:test";
import assert from "node:assert/strict";
import {
  deliveryArea,
  isMapPoint,
  parseAddresses,
  parseRoadRoute,
  pickupToDeliveryUrl,
  routeSummary,
} from "../src/lib/maps";
import { DemoStore, demoUsers } from "../src/lib/demo";

test("offer map uses a coarse grid; exact delivery pin unlocks only for the claimant", () => {
  const store = new DemoStore(),
    driver = demoUsers.find((u) => u.role === "driver")!;
  const offer = store
    .snapshot(driver)
    .orders.find((o) => o.status === "awaiting_driver")!;
  const exact = store.orders.find((o) => o.id === offer.id)!.details!;
  assert.equal(offer.details, undefined);
  assert.deepEqual(
    {
      latitude: offer.delivery_area_latitude,
      longitude: offer.delivery_area_longitude,
    },
    deliveryArea(exact as { latitude: number; longitude: number }),
  );
  assert.notEqual(offer.delivery_area_latitude, exact.latitude);
  store.command(driver, { action: "accept", order_id: offer.id });
  assert.equal(
    store.snapshot(driver).orders.find((o) => o.id === offer.id)!.details!
      .latitude,
    exact.latitude,
  );
  assert.equal(deliveryArea(null), null);
  assert.equal(isMapPoint({ latitude: 24, longitude: NaN }), false);
  assert.equal(isMapPoint({ latitude: 91, longitude: 39 }), false);
  assert.deepEqual(deliveryArea({ latitude: -0.001, longitude: -0.001 }), {
    latitude: -0.01,
    longitude: -0.01,
  });
});

test("address results keep latitude/longitude order and reject malformed provider data", () => {
  const results = parseAddresses({
    results: [
      {
        lat: 24.49,
        lon: 39.58,
        formatted: "Example street, Madinah",
        suburb: "Example district",
      },
      { lat: "24.49", lon: 39.58, formatted: "Bad point" },
      { lat: 24.5, lon: 39.6 },
    ],
  });
  assert.deepEqual(results, [
    {
      latitude: 24.49,
      longitude: 39.58,
      address: "Example street, Madinah",
      district: "Example district",
    },
  ]);
  assert.deepEqual(parseAddresses({ error: "quota" }), []);
});

test("road geometry converts GeoJSON lon/lat, keeps provider metrics, and never invents a route", () => {
  const route = parseRoadRoute({
    features: [
      {
        properties: { distance: 3200, time: 540 },
        geometry: {
          type: "MultiLineString",
          coordinates: [
            [
              [39.58, 24.49],
              [39.581, 24.492],
              [39.59, 24.5],
            ],
          ],
        },
      },
    ],
  });
  assert.deepEqual(route.points[0], { latitude: 24.49, longitude: 39.58 });
  assert.equal(routeSummary(route), "3.2 km · 9 min");
  assert.throws(() => parseRoadRoute({ features: [] }), /No driving route/);
  assert.throws(
    () =>
      parseRoadRoute({
        features: [
          {
            properties: { distance: -1, time: 10 },
            geometry: {
              type: "LineString",
              coordinates: [
                [39.58, 24.49],
                [39.59, 24.5],
              ],
            },
          },
        ],
      }),
    /No driving route/,
  );
  const url = new URL(pickupToDeliveryUrl(route.points[0], route.points[2]));
  assert.equal(url.searchParams.get("origin"), "24.49,39.58");
  assert.equal(url.searchParams.get("destination"), "24.5,39.59");
  assert.equal(url.searchParams.get("travelmode"), "driving");
});
