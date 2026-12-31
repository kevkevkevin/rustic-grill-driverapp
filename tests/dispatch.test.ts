import { checkpointJpeg } from "./checkpoint-fixture";
import test from "node:test";
import assert from "node:assert/strict";
import { DemoStore, branchIds } from "../src/lib/demo";

test("exclusive claims, single active job, and private customer access", async () => {
  const s = new DemoStore(),
    [manager, admin, d1, d2] = s.users;
  const offer = s.orders[0],
    second = s.orders[1];
  assert.equal(
    s.snapshot(d1).orders.find((o) => o.id === offer.id)?.details,
    undefined,
  );
  assert.equal(
    s.snapshot(d1).orders.find((o) => o.id === offer.id)?.food_total,
    0,
  );
  const claims = await Promise.allSettled([
    Promise.resolve().then(() =>
      s.command(d1, { action: "accept", order_id: offer.id }),
    ),
    Promise.resolve().then(() =>
      s.command(d2, { action: "accept", order_id: offer.id }),
    ),
  ]);
  assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1);
  assert.equal(offer.driver_id, d1.id);
  assert.ok(s.snapshot(d1).orders.find((o) => o.id === offer.id)?.details);
  assert.equal(
    s.snapshot(d2).orders.find((o) => o.id === offer.id),
    undefined,
  );
  assert.throws(
    () => s.command(d1, { action: "accept", order_id: second.id }),
    /current delivery/,
  );
  assert.equal(
    s.command(d1, { action: "accept", order_id: offer.id }),
    offer.id,
  );
  assert.throws(
    () =>
      s.command(d1, {
        action: "status",
        order_id: offer.id,
        status: "out_for_delivery",
      }),
    /not allowed/,
  );
  s.command(manager, { action: "kitchen", order_id: offer.id });
  s.command(d1, {
    action: "status",
    order_id: offer.id,
    status: "arrived",
    photo: checkpointJpeg,
  });
  assert.throws(
    () => s.command(d1, { action: "pickup", order_id: offer.id }),
    /Arrival must be confirmed/,
  );
  assert.throws(
    () => s.command(d1, { action: "confirm_arrival", order_id: offer.id }),
    /manager/,
  );
  s.command(manager, { action: "confirm_arrival", order_id: offer.id });
  s.command(d1, { action: "pickup", order_id: offer.id });
  assert.throws(
    () =>
      s.command(d1, {
        action: "status",
        order_id: offer.id,
        status: "awaiting_driver",
        reason: "Already collected",
      }),
    /not allowed/,
  );
  assert.throws(
    () =>
      s.command(manager, {
        action: "status",
        order_id: offer.id,
        status: "out_for_delivery",
      }),
    /reason/,
  );
  s.command(manager, {
    action: "status",
    order_id: offer.id,
    status: "out_for_delivery",
    reason: "Handover confirmed at counter",
  });
  s.command(d1, { action: "availability", online: false });
  assert.ok(
    s.snapshot(d1).orders.find((o) => o.id === offer.id)?.details,
    "reconnect/offline must preserve the assignment",
  );
  const originalEarnings = s.earnings.length;
  assert.throws(
    () =>
      s.command(d1, {
        action: "status",
        order_id: offer.id,
        status: "delivered",
        photo: checkpointJpeg,
      }),
    /cash amount/,
  );
  s.command(d1, {
    action: "status",
    order_id: offer.id,
    status: "delivered",
    photo: checkpointJpeg,
    cash_collected: offer.food_total + offer.delivery_fee,
  });
  s.command(d1, {
    action: "status",
    order_id: offer.id,
    status: "delivered",
    photo: checkpointJpeg,
    cash_collected: offer.food_total + offer.delivery_fee,
  });
  assert.equal(s.earnings.length, originalEarnings + 1);
  assert.equal(
    s.snapshot(d1).orders.find((o) => o.id === offer.id)?.details,
    undefined,
  );
  assert.equal(s.drivers[0].busy, false);
  assert.equal(s.drivers[0].online, false);
  s.command(admin, {
    action: "driver_status",
    driver_id: d1.id,
    approval: "suspended",
  });
  assert.throws(
    () => s.command(d1, { action: "availability", online: true }),
    /approved/,
  );
});

test("one driver racing two orders claims only one; branches and admin actions stay restricted", async () => {
  const s = new DemoStore(),
    manager = s.users[0],
    d = s.users[2];
  const claims = await Promise.allSettled(
    s.orders
      .slice(0, 2)
      .map((o) =>
        Promise.resolve().then(() =>
          s.command(d, { action: "accept", order_id: o.id }),
        ),
      ),
  );
  assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1);
  assert.ok(
    s.snapshot(manager).orders.every((o) => o.branch_id === branchIds[0]),
  );
  assert.throws(
    () => s.command(manager, { action: "kitchen", order_id: s.orders[2].id }),
    /cannot update/,
  );
  assert.throws(
    () =>
      s.command(manager, {
        action: "driver_status",
        driver_id: d.id,
        approval: "approved",
      }),
    /admin/,
  );
});

test("releasing a pre-pickup assignment reopens an offer; declines are per driver", () => {
  const s = new DemoStore(),
    d1 = s.users[2],
    d2 = s.users[3],
    order = s.orders[0];
  s.command(d1, { action: "decline", order_id: order.id });
  assert.equal(
    s.snapshot(d1).orders.find((o) => o.id === order.id),
    undefined,
  );
  assert.ok(s.snapshot(d2).orders.find((o) => o.id === order.id));
  s.command(s.users[0], { action: "broadcast", order_id: order.id });
  assert.ok(s.snapshot(d1).orders.find((o) => o.id === order.id));
  s.command(d1, { action: "accept", order_id: order.id });
  s.command(d1, {
    action: "status",
    order_id: order.id,
    status: "awaiting_driver",
    reason: "Vehicle issue",
  });
  assert.equal(order.driver_id, null);
  assert.equal(s.drivers[0].busy, false);
  assert.equal(
    s.snapshot(d1).orders.find((o) => o.id === order.id)?.details,
    undefined,
  );
});
