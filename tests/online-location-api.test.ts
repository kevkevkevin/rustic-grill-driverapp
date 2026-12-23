import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET, POST } from "../src/app/api/presence/route";
import { GET as deliveryLocation } from "../src/app/api/tracking/route";
import { getDemoStore } from "../src/lib/demo";

test("online location endpoint validates consent fix, separates driver identity, and feeds assigned delivery maps", async () => {
  const store = getDemoStore(),
    driver = store.users.find((u) => u.role === "driver")!,
    manager = store.users.find((u) => u.role === "manager")!;
  const other = store.users.filter((u) => u.role === "driver")[1];
  const post = (id: string, body: object, site = "same-origin") =>
    POST(
      new NextRequest("http://localhost/api/presence", {
        method: "POST",
        headers: {
          "x-demo-user": id,
          "sec-fetch-site": site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  const get = (id: string) =>
    GET(
      new NextRequest("http://localhost/api/presence", {
        headers: { "x-demo-user": id },
      }),
    );
  const fix = {
    latitude: 24.49,
    longitude: 39.59,
    accuracy: 15,
    captured_at: new Date().toISOString(),
  };
  assert.equal((await get("unknown-user")).status, 401);
  assert.equal((await post(manager.id, { action: "start", fix })).status, 403);
  assert.equal(
    (await post(driver.id, { action: "start", fix }, "cross-site")).status,
    403,
  );
  assert.equal((await post(driver.id, { action: "start" })).status, 400);
  assert.equal(
    (await post(driver.id, { action: "start", fix: { ...fix, latitude: 100 } }))
      .status,
    400,
  );
  const session = (
    await (
      await post(driver.id, { action: "start", fix, driver_id: other.id })
    ).json()
  ).result;
  assert.equal(typeof session, "string");
  const visible = (await (await get(manager.id)).json()).locations;
  assert.equal(visible.length, 1);
  assert.equal(visible[0].driver_id, driver.id);
  assert.equal("session_id" in visible[0], false);
  assert.equal((await (await get(other.id)).json()).locations.length, 0);
  const order = store
    .snapshot(driver)
    .orders.find((o) => o.status === "awaiting_driver")!;
  store.command(driver, { action: "accept", order_id: order.id });
  const map = (
    await (
      await deliveryLocation(
        new NextRequest(`http://localhost/api/tracking?order_id=${order.id}`, {
          headers: { "x-demo-user": manager.id },
        }),
      )
    ).json()
  ).location;
  assert.equal(map.order_id, order.id);
  assert.equal(map.latitude, fix.latitude);
  await post(other.id, { action: "stop", session_id: session });
  assert.equal((await (await get(manager.id)).json()).locations.length, 1);
  await post(driver.id, { action: "stop", session_id: session });
  assert.equal((await (await get(manager.id)).json()).locations.length, 0);
  assert.equal(store.drivers.find((d) => d.id === driver.id)!.online, false);
  assert.equal(
    store.orders.find((o) => o.id === order.id)!.driver_id,
    driver.id,
    "going offline keeps delivery assigned",
  );
});
