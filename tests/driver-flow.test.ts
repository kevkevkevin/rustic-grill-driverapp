import test from "node:test";
import assert from "node:assert/strict";
import { DemoStore } from "../src/lib/demo";
import { branchNavigationUrl, BRANCH_LOCATIONS } from "../src/lib/locations";
import {
  driverJobs,
  driverJourney,
  driverNextStep,
} from "../src/lib/driver-flow";

test("branch navigation uses the exact Madinah and Makkah pickup pins", () => {
  assert.equal(
    new URL(branchNavigationUrl(BRANCH_LOCATIONS[0])!).searchParams.get(
      "destination",
    ),
    "24.48851729676658,39.5838065382131",
  );
  assert.equal(
    new URL(branchNavigationUrl(BRANCH_LOCATIONS[1])!).searchParams.get(
      "destination",
    ),
    "21.35951433484116,39.8759662541971",
  );
  assert.equal(
    branchNavigationUrl({
      id: "other-branch",
      name: "Other",
      district: "Other",
      address: "Unknown",
    }),
    null,
  );
});

test("a driver's active job remains visible after midnight and while offline", () => {
  const store = new DemoStore(),
    driver = store.users[2],
    order = store.orders[0];
  store.command(driver, { action: "accept", order_id: order.id });
  order.created_at = "2025-01-01T00:00:00Z";
  store.command(driver, { action: "availability", online: false });
  const jobs = driverJobs(store.snapshot(driver));
  assert.equal(jobs.active?.id, order.id);
  assert.equal(jobs.offers.length, 0);
  assert.ok(jobs.active?.details);
});

test("the single driver action follows the kitchen readiness and delivery stages", () => {
  const store = new DemoStore(),
    order = store.orders[0];
  assert.equal(driverNextStep(order), null);
  order.status = "assigned";
  assert.equal(driverNextStep(order)?.status, "arrived");
  order.status = "arrived";
  order.kitchen_status = "preparing";
  assert.equal(driverNextStep(order), null);
  order.kitchen_status = "ready";
  assert.equal(
    driverNextStep(order),
    null,
    "ready food does not bypass manager arrival confirmation",
  );
  assert.equal(driverJourney(order).phase, "arrival_pending");
  order.arrival_confirmed_at = new Date().toISOString();
  assert.equal(driverNextStep(order)?.action, "pickup");
  assert.equal(driverJourney(order).phase, "ready_to_collect");
  order.picked_up_at = new Date().toISOString();
  assert.equal(driverNextStep(order)?.status, "out_for_delivery");
  assert.equal(driverNextStep(order)?.label, "Start delivery");
  assert.equal(driverJourney(order).phase, "collected");
  order.status = "out_for_delivery";
  assert.equal(driverNextStep(order)?.status, "delivered");
  order.status = "delivered";
  assert.equal(driverNextStep(order), null);
  assert.equal(driverJourney(order).phase, "delivered");
});
