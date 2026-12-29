import test from "node:test";
import assert from "node:assert/strict";
import { demoCommerce } from "../src/lib/demo-commerce";
import { getDemoStore, demoUsers } from "../src/lib/demo";
import { pushPayload } from "../src/lib/push";
test("online checkout creates branch orders automatically; acceptance and publication are separate and rejection reaches the customer", () => {
  const store = getDemoStore(),
    manager = demoUsers.find((u) => u.role === "manager")!,
    driver = demoUsers.find((u) => u.role === "driver")!;
  const customer = "40000000-0000-4000-8000-000000000009";
  demoCommerce.command(customer, "profile", {
    name: "Fictional Customer",
    phone: "+966500000000",
    city: "madinah",
  });
  const address = demoCommerce.command(customer, "address", {
    label: "Home",
    city: "madinah",
    address: "Fictional entrance street",
    district: "Test district",
    notes: "",
    latitude: 24.49,
    longitude: 39.59,
  });
  demoCommerce.saveMenu({
    action: "shop",
    city: "madinah",
    version: 1,
    delivery_fee: 1500,
    accepting_orders: true,
  });
  const checkout = (key: string) =>
    demoCommerce.command(customer, "checkout", {
      city: "madinah",
      address_id: address,
      payment: "cash",
      checkout_key: key,
      expected_total: 3500,
      expected_delivery_fee: 1500,
      lines: [
        { key: "one", item_id: "rustic-burger", quantity: 1, extras: [] },
      ],
    }) as string;
  const before = store.orders.length;
  const first = checkout("50000000-0000-4000-8000-000000000009");
  assert.equal(store.orders.length, before + 1);
  assert.ok(
    store
      .snapshot(manager)
      .orders.some(
        (o) => o.id === first && o.customer_order && o.status === "draft",
      ),
  );
  assert.ok(!store.snapshot(driver).orders.some((o) => o.id === first));
  assert.throws(
    () => store.command(manager, { action: "broadcast", order_id: first }),
    /Accept this online order/,
  );
  assert.throws(
    () =>
      store.command(driver, {
        action: "review_customer",
        order_id: first,
        accept: true,
      }),
    /branch manager/,
  );
  store.command(manager, {
    action: "review_customer",
    order_id: first,
    accept: true,
  });
  assert.ok(
    demoCommerce.snapshot(customer).orders.find((o) => o.id === first)
      ?.confirmed_at,
  );
  assert.equal(store.orders.find((o) => o.id === first)?.status, "draft");
  store.command(manager, { action: "broadcast", order_id: first });
  assert.equal(
    store.orders.find((o) => o.id === first)?.status,
    "awaiting_driver",
  );
  const second = checkout("50000000-0000-4000-8000-000000000010"),
    message = "Sorry, the requested dish is sold out.";
  assert.throws(
    () =>
      store.command(manager, {
        action: "review_customer",
        order_id: second,
        accept: false,
        message: " ",
      }),
    /rejection message/,
  );
  store.command(manager, {
    action: "review_customer",
    order_id: second,
    accept: false,
    message,
  });
  const receipt = demoCommerce
    .snapshot(customer)
    .orders.find((o) => o.id === second)!;
  assert.equal(receipt.status, "cancelled");
  assert.equal(receipt.restaurant_message, message);
  assert.match(
    pushPayload("customer_rejected", second, message).body,
    /requested dish is sold out/,
  );
  assert.equal(
    pushPayload("customer_rejected", second, message).audience,
    "customer",
  );
  assert.equal(pushPayload("new_customer_order", second).audience, undefined);
});
