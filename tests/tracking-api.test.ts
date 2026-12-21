import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST, GET } from "../src/app/api/tracking/route";
import { getDemoStore } from "../src/lib/demo";
import { liveConfigured } from "../src/lib/supabase";

test("tracking endpoints require a driver-owned active job and return no location to other drivers", async () => {
  assert.equal(liveConfigured, false);
  const driver = getDemoStore().users.find((u) => u.role === "driver")!,
    manager = getDemoStore().users.find((u) => u.role === "manager")!,
    other = getDemoStore().users.filter((u) => u.role === "driver")[1];
  const order = getDemoStore()
    .snapshot(driver)
    .orders.find((o) => o.status === "awaiting_driver")!;
  const post = (user: string, body: object, site = "same-origin") =>
    POST(
      new NextRequest("http://localhost/api/tracking", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-demo-user": user,
          "sec-fetch-site": site,
        },
        body: JSON.stringify(body),
      }),
    );
  const get = (user: string) =>
    GET(
      new NextRequest(`http://localhost/api/tracking?order_id=${order.id}`, {
        headers: { "x-demo-user": user },
      }),
    );
  assert.equal(
    (await post(manager.id, { action: "start", order_id: order.id })).status,
    403,
  );
  assert.equal(
    (await post(driver.id, { action: "start", order_id: order.id })).status,
    400,
  );
  getDemoStore().command(driver, { action: "accept", order_id: order.id });
  const session = (
    await (
      await post(driver.id, { action: "start", order_id: order.id })
    ).json()
  ).result;
  assert.equal(typeof session, "string");
  const body = {
    action: "report",
    order_id: order.id,
    session_id: session,
    fix: {
      latitude: 24.49,
      longitude: 39.59,
      accuracy: 20,
      captured_at: new Date().toISOString(),
    },
  };
  assert.equal((await post(driver.id, body, "cross-site")).status, 403);
  assert.equal(
    (await post(driver.id, { ...body, fix: { ...body.fix, latitude: 100 } }))
      .status,
    400,
  );
  assert.equal((await post(driver.id, body)).status, 200);
  const visible = (await (await get(manager.id)).json()).location;
  assert.equal(visible.latitude, 24.49);
  assert.equal("session_id" in visible, false);
  assert.equal((await (await get(other.id)).json()).location, null);
  assert.equal((await get("unknown-user")).status, 401);
  await post(driver.id, {
    action: "stop",
    order_id: order.id,
    session_id: session,
  });
  assert.equal((await (await get(manager.id)).json()).location, null);
});
