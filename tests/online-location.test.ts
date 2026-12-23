import test from "node:test";
import assert from "node:assert/strict";
import { requestLocation } from "../src/lib/online-location";
import { DemoOnlineLocations } from "../src/lib/demo-online-location";
import { DemoStore } from "../src/lib/demo";
import { LocationPublisher } from "../src/lib/location-publisher";

test("online location permission must yield a fresh fix before an online session can start", async () => {
  let requested = 0;
  const fix = await requestLocation({
    getCurrentPosition: (success, _fail, options) => {
      requested++;
      assert.equal(options?.enableHighAccuracy, true);
      assert.equal(options?.timeout, 20000);
      success({
        coords: { latitude: 24.49, longitude: 39.59, accuracy: 15 },
        timestamp: Date.now(),
      } as GeolocationPosition);
    },
  });
  assert.equal(requested, 1);
  assert.equal(fix.latitude, 24.49);
  for (const code of [1, 2, 3])
    await assert.rejects(
      requestLocation({
        getCurrentPosition: (_success, fail) => {
          fail!({ code } as GeolocationPositionError);
        },
      }),
      code === 1 ? /blocked/ : code === 3 ? /timed out/ : /location services/,
    );
  await assert.rejects(
    requestLocation({
      getCurrentPosition: (success) => {
        success({
          coords: { latitude: 24.49, longitude: 39.59, accuracy: 15 },
          timestamp: Date.now() - 180000,
        } as GeolocationPosition);
      },
    }),
    /recent GPS/,
  );
});

test("online sharing uses the initial fix and old sessions cannot stop a newer session", async () => {
  const store = new DemoStore(),
    locations = new DemoOnlineLocations(store);
  const driver = store.users.find((u) => u.role === "driver")!;
  const manager = store.users.find((u) => u.role === "manager")!;
  const other = store.users.filter((u) => u.role === "driver")[1];
  const fix = {
    latitude: 24.49,
    longitude: 39.59,
    accuracy: 15,
    captured_at: new Date().toISOString(),
  };
  store.command(driver, { action: "availability", online: false });
  assert.throws(
    () => locations.command(driver, { action: "start" }),
    /valid GPS/,
  );
  assert.equal(store.drivers.find((d) => d.id === driver.id)!.online, false);
  let watcher = 0;
  const publisher = new LocationPublisher(
    driver.id,
    driver.id,
    { watchPosition: () => ++watcher, clearWatch: () => {} },
    async ({ order_id: _order, ...input }) => ({
      result: locations.command(driver, input),
    }),
    () => {},
  );
  assert.equal(watcher, 0);
  assert.equal(await publisher.start(fix), true);
  assert.equal(watcher, 1);
  assert.equal(locations.read(manager).length, 1);
  assert.equal("session_id" in locations.read(manager)[0], false);
  assert.equal(locations.read(other).length, 0);
  const next = locations.command(driver, { action: "start", fix }) as string;
  await publisher.stop();
  assert.equal(
    locations.read(manager).length,
    1,
    "late stop does not remove new session",
  );
  assert.equal(store.drivers.find((d) => d.id === driver.id)!.online, true);
  locations.command(driver, { action: "stop", session_id: next });
  assert.equal(locations.read(manager).length, 0);
  assert.equal(store.drivers.find((d) => d.id === driver.id)!.online, false);
  publisher.dispose();
});
