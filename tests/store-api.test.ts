import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as menu } from "../src/app/api/store/menu/route";
import {
  GET as customerGet,
  POST as customerPost,
} from "../src/app/api/store/customer/route";
import { POST as adminPost } from "../src/app/api/store/admin/route";
import { GET as track } from "../src/app/api/store/tracking/route";
test("customer API separates profiles and orders, protects admin writes, validates checkout and accepts an idempotent order", async () => {
  const id = "40000000-0000-4000-8000-000000000001",
    other = "40000000-0000-4000-8000-000000000002";
  const post = (
    action: string,
    input: object,
    who = id,
    site = "same-origin",
  ) =>
    customerPost(
      new NextRequest("http://localhost/api/store/customer", {
        method: "POST",
        headers: {
          "x-demo-customer": who,
          "sec-fetch-site": site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, input }),
      }),
    );
  const get = (who = id) =>
    customerGet(
      new NextRequest("http://localhost/api/store/customer", {
        headers: { "x-demo-customer": who },
      }),
    );
  const catalog = await (
    await menu(new NextRequest("http://localhost/api/store/menu?city=madinah"))
  ).json();
  assert.equal(
    catalog.menu.sections.some((s: { id: string }) => s.id === "breakfast"),
    false,
  );
  assert.equal(
    (
      await post(
        "profile",
        { name: "Fictional", phone: "+966500000000", city: "madinah" },
        id,
        "cross-site",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await post("profile", {
        name: "Fictional",
        phone: "bad",
        city: "madinah",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await post("profile", {
        name: "Fictional",
        phone: "+966500000000",
        city: "madinah",
      })
    ).status,
    200,
  );
  const address = (
    await (
      await post("address", {
        label: "Home",
        city: "madinah",
        address: "Fictional test street",
        district: "Test district",
        notes: "",
        latitude: 24.49,
        longitude: 39.59,
      })
    ).json()
  ).result;
  assert.equal((await (await get(other)).json()).addresses.length, 0);
  const setFee = (who: string) =>
    adminPost(
      new NextRequest("http://localhost/api/store/admin", {
        method: "POST",
        headers: { "x-demo-user": who, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "shop",
          city: "madinah",
          version: 1,
          delivery_fee: 1500,
          accepting_orders: true,
        }),
      }),
    );
  assert.equal(
    (await setFee("20000000-0000-4000-8000-000000000001")).status,
    403,
  );
  assert.equal(
    (await setFee("20000000-0000-4000-8000-000000000002")).status,
    200,
  );
  const input = {
    city: "madinah",
    address_id: address,
    payment: "cash",
    checkout_key: "50000000-0000-4000-8000-000000000001",
    expected_total: 3500,
    expected_delivery_fee: 1500,
    lines: [{ key: "one", item_id: "rustic-burger", quantity: 1, extras: [] }],
  };
  assert.equal(
    (await post("checkout", { ...input, expected_total: 1 })).status,
    400,
  );
  const order = (await (await post("checkout", input)).json()).result;
  assert.ok(order);
  assert.equal((await (await post("checkout", input)).json()).result, order);
  const own = await (await get()).json();
  assert.equal(own.orders.length, 1);
  assert.equal(own.orders[0].items[0].unit_price, 3500);
  assert.equal((await (await get(other)).json()).orders.length, 0);
  const tracking = await track(
    new NextRequest(`http://localhost/api/store/tracking?order_id=${order}`, {
      headers: { "x-demo-customer": other },
    }),
  );
  assert.equal(tracking.status, 400);
});
