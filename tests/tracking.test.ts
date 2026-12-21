import test from "node:test";
import assert from "node:assert/strict";
import { DemoStore } from "../src/lib/demo";
import { DemoTrackingStore } from "../src/lib/demo-tracking";
import {
  trackingFreshness,
  validTrackingFix,
  type TrackingCommand,
} from "../src/lib/tracking";
import {
  LocationPublisher,
  type SharingState,
} from "../src/lib/location-publisher";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
test("a late upload acknowledgement cannot restore sharing after Stop", async () => {
  let success: PositionCallback = () => {};
  let release!: (value: { result: boolean }) => void;
  const states: SharingState[] = [];
  const publisher = new LocationPublisher(
    "order",
    "driver",
    {
      watchPosition: (ok) => {
        success = ok;
        return 1;
      },
      clearWatch: () => {},
    },
    (input) =>
      input.action === "report"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({
            result: input.action === "start" ? "session" : null,
          }),
    (state) => states.push(state),
  );
  await publisher.start();
  success({
    coords: { latitude: 24.49, longitude: 39.59, accuracy: 20 },
    timestamp: Date.now(),
  } as GeolocationPosition);
  await publisher.stop();
  release({ result: true });
  await tick();
  assert.equal(states.at(-1)!.status, "off");
  assert.equal(states.at(-1)!.location, null);
  publisher.dispose();
});
test("browser publisher requires opt-in, handles denied permission, and ignores fixes after Stop", async () => {
  let success: PositionCallback = () => {},
    failure: PositionErrorCallback = () => {},
    watchCount = 0,
    clearCount = 0;
  const commands: TrackingCommand[] = [];
  const states: SharingState[] = [];
  const geo = {
    watchPosition: (
      ok: PositionCallback,
      fail: PositionErrorCallback | null,
    ) => {
      watchCount++;
      success = ok;
      failure = fail!;
      return 7;
    },
    clearWatch: (id: number) => {
      assert.equal(id, 7);
      clearCount++;
    },
  };
  const publisher = new LocationPublisher(
    "order",
    "driver",
    geo,
    async (input) => {
      commands.push(input);
      return { result: input.action === "start" ? "session" : true };
    },
    (s) => states.push(s),
  );
  assert.equal(watchCount, 0, "no device location access before opting in");
  await publisher.start();
  assert.equal(watchCount, 1);
  success({
    coords: { latitude: 24.49, longitude: 39.59, accuracy: 20 },
    timestamp: Date.now(),
  } as GeolocationPosition);
  await tick();
  assert.equal(states.at(-1)!.status, "sharing");
  await publisher.stop();
  assert.equal(clearCount, 1);
  const before = commands.length;
  success({
    coords: { latitude: 24.5, longitude: 39.6, accuracy: 20 },
    timestamp: Date.now() + 1000,
  } as GeolocationPosition);
  await tick();
  assert.equal(commands.length, before, "late GPS fix is ignored");
  await publisher.start();
  failure({ code: 1, message: "Denied" } as GeolocationPositionError);
  await tick();
  assert.equal(states.at(-1)!.status, "error");
  assert.match(states.at(-1)!.error, /permission was blocked/);
  assert.equal(clearCount, 2);
  publisher.dispose();
});
test("stopping during async session creation clears it without ever starting GPS", async () => {
  let release!: (value: { result: string }) => void;
  let watchers = 0;
  const actions: TrackingCommand[] = [];
  const publisher = new LocationPublisher(
    "order",
    "driver",
    {
      watchPosition: () => {
        watchers++;
        return 1;
      },
      clearWatch: () => {},
    },
    (input) => {
      actions.push(input);
      return input.action === "start"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({ result: null });
    },
    () => {},
  );
  const starting = publisher.start();
  await publisher.stop();
  release({ result: "late-session" });
  await starting;
  assert.equal(watchers, 0);
  assert.equal(actions.at(-1)!.action, "stop");
  assert.equal(actions.at(-1)!.session_id, "late-session");
  publisher.dispose();
});
test("demo GPS permissions, freshness and lifecycle match active-delivery access", () => {
  const store = new DemoStore(),
    gps = new DemoTrackingStore(store),
    driver = store.users.find((u) => u.role === "driver")!,
    manager = store.users.find((u) => u.role === "manager")!,
    other = store.users.filter((u) => u.role === "driver")[1];
  const order = store
    .snapshot(driver)
    .orders.find((o) => o.status === "awaiting_driver")!;
  store.command(driver, { action: "accept", order_id: order.id });
  const session = gps.command(driver, {
    action: "start",
    order_id: order.id,
  }) as string;
  const fix = {
    latitude: 24.49,
    longitude: 39.59,
    accuracy: 15,
    captured_at: new Date().toISOString(),
  };
  gps.command(driver, {
    action: "report",
    order_id: order.id,
    session_id: session,
    fix,
  });
  assert.equal(gps.read(other, order.id), null);
  assert.equal(trackingFreshness(gps.read(manager, order.id)), "live");
  const location = gps.read(manager, order.id)!;
  assert.equal(trackingFreshness(location, Date.now() + 31000), "stale");
  assert.equal(trackingFreshness(location, Date.now() + 310000), "expired");
  assert.equal(validTrackingFix({ ...fix, accuracy: Infinity }), false);
  assert.equal(
    validTrackingFix({
      ...fix,
      captured_at: new Date(Date.now() + 60000).toISOString(),
    }),
    false,
  );
  gps.command(driver, {
    action: "stop",
    order_id: order.id,
    session_id: session,
  });
  assert.equal(
    gps.command(driver, {
      action: "report",
      order_id: order.id,
      session_id: session,
      fix,
    }),
    false,
  );
  assert.equal(gps.read(manager, order.id), null);
  const next = gps.command(driver, {
    action: "start",
    order_id: order.id,
  }) as string;
  gps.command(driver, {
    action: "report",
    order_id: order.id,
    session_id: next,
    fix,
  });
  store.command(driver, {
    action: "status",
    order_id: order.id,
    status: "awaiting_driver",
    reason: "Problem",
  });
  assert.equal(gps.read(manager, order.id), null);
});
