import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("customer checkout computes prices, respects branch availability, is idempotent, and isolates customer records", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    await db.exec(await readFile("supabase/seed.sql", "utf8"));
    const admin = "20000000-0000-4000-8000-000000000002",
      manager = "20000000-0000-4000-8000-000000000001",
      customer = "40000000-0000-4000-8000-000000000001",
      other = "40000000-0000-4000-8000-000000000002";
    for (const id of [admin, manager, customer, other])
      await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,'Admin','admin'),($2,'Manager','manager')",
      [admin, manager],
    );
    await db.query(
      "insert into public.manager_branches values($1,'10000000-0000-4000-8000-000000000001')",
      [manager],
    );
    const as = async <T>(id: string, sql: string, args: unknown[] = []) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await db.exec("set role authenticated");
      try {
        return await db.query<T>(sql, args);
      } finally {
        await db.exec("reset role");
      }
    };
    const rpc = async <T = unknown>(id: string, name: string, input: object) =>
      (
        await as<{ result: T }>(id, `select public.${name}($1::jsonb) result`, [
          JSON.stringify(input),
        ])
      ).rows[0].result;
    await db.exec("set role anon");
    const menu = (
      await db.query<{ result: { items: { id: string }[] } }>(
        "select public.shop_catalog() result",
      )
    ).rows[0].result;
    assert.ok(menu.items.length > 40);
    assert.ok(!menu.items.some((i) => i.id === "rustic-breakfast"));
    await assert.rejects(
      db.query("select public.customer_snapshot()"),
      /permission denied/,
    );
    await db.exec("reset role");
    for (const id of [customer, other])
      await rpc(id, "save_customer", {
        name: "Fictional Customer",
        phone: "+966500000000",
        city: "madinah",
        language: "en",
      });
    const address = await rpc<string>(customer, "save_customer_address", {
      label: "Home",
      city: "madinah",
      address: "Fictional test street",
      district: "Test district",
      notes: "",
      latitude: 24.49,
      longitude: 39.59,
    });
    await assert.rejects(
      rpc(other, "save_customer_address", {
        id: address,
        label: "Other",
        city: "madinah",
        address: "Fictional test street",
        district: "Test",
        latitude: 24.49,
        longitude: 39.59,
      }),
      /saved addresses/,
    );
    const checkout = {
      city: "madinah",
      checkout_key: "50000000-0000-4000-8000-000000000001",
      address_id: address,
      payment: "cash",
      expected_total: 7600,
      expected_delivery_fee: 1500,
      lines: [
        {
          item_id: "rustic-burger",
          quantity: 2,
          extras: ["addon-4"],
          price: 1,
        },
      ],
      total: 1,
    };
    await assert.rejects(
      rpc(customer, "place_customer_order", checkout),
      /not open/,
    );
    await assert.rejects(
      rpc(customer, "save_menu", {
        action: "shop",
        city: "madinah",
        version: 1,
        delivery_fee: 1500,
        accepting_orders: true,
      }),
      /Only an admin/,
    );
    await rpc(admin, "save_menu", {
      action: "shop",
      city: "madinah",
      version: 1,
      delivery_fee: 1500,
      accepting_orders: true,
    });
    await assert.rejects(
      rpc(customer, "place_customer_order", { ...checkout, expected_total: 1 }),
      /Prices changed/,
    );
    const id = await rpc<string>(customer, "place_customer_order", checkout);
    assert.equal(await rpc(customer, "place_customer_order", checkout), id);
    const row = (
      await db.query<{
        status: string;
        food_total: number;
        delivery_fee: number;
      }>(
        "select o.status,d.food_total,o.delivery_fee from public.orders o join public.order_private_details d on d.order_id=o.id where o.id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(row.food_total, 7600);
    assert.equal(row.delivery_fee, 1500);
    assert.equal(row.status, "draft");
    assert.equal(
      (
        await db.query(
          "select column_name from information_schema.columns where table_schema='public' and table_name='orders' and column_name in ('customer_id','checkout_key')",
        )
      ).rows.length,
      0,
      "account identifiers and checkout keys remain private",
    );
    const otherSnap = (
      await as<{ r: { orders: unknown[] } }>(
        other,
        "select public.customer_snapshot() r",
      )
    ).rows[0].r;
    assert.equal(otherSnap.orders.length, 0);
    await assert.rejects(
      as(other, "select public.customer_tracking($1)", [id]),
      /own order/,
    );
    assert.equal(
      (await as(customer, "select * from public.orders")).rows.length,
      0,
      "customers have no staff order access",
    );
    assert.equal(
      (await as(other, "select * from public.order_items")).rows.length,
      0,
    );
    assert.equal(
      (await as(manager, "select * from public.order_items")).rows.length,
      1,
    );
    await as(manager, "select public.review_customer_order($1,true)", [id]);
    await as(manager, "select public.publish_order($1)", [id]);
    assert.ok(
      (
        await db.query<{ confirmed: unknown }>(
          "select customer_confirmed_at confirmed from public.orders where id=$1",
          [id],
        )
      ).rows[0].confirmed,
    );
    await assert.rejects(
      rpc(customer, "place_customer_order", {
        ...checkout,
        checkout_key: "50000000-0000-4000-8000-000000000002",
        lines: [
          { item_id: "rustic-fries", quantity: 1, side: "invalid", extras: [] },
        ],
      }),
      /valid option/,
    );
    await db.query(
      "update public.menu_availability set available=false where item_id='rustic-burger' and city='madinah'",
    );
    await assert.rejects(
      rpc(customer, "place_customer_order", {
        ...checkout,
        checkout_key: "50000000-0000-4000-8000-000000000003",
      }),
      /unavailable/,
    );
    const own = (
      await as<{ r: { orders: { items: { unit_price: number }[] }[] } }>(
        customer,
        "select public.customer_snapshot() r",
      )
    ).rows[0].r;
    assert.equal(
      own.orders[0].items[0].unit_price,
      3800,
      "historical receipt does not change",
    );
    const newItem = {
      action: "item",
      id: "test-new-item",
      category_id: "burgers",
      config: { en: "Test item", ar: "طبق تجريبي", img: "tenders" },
      price: 1000,
      sort_order: 50,
      version: 0,
      availability: {
        madinah: { visible: true, available: true },
        makkah: { visible: false, available: false },
      },
    };
    await assert.rejects(rpc(manager, "save_menu", newItem), /Only an admin/);
    await rpc(admin, "save_menu", newItem);
    await rpc(admin, "save_menu", { ...newItem, version: 1, price: 1200 });
    await assert.rejects(
      rpc(admin, "save_menu", { ...newItem, version: 1, price: 1300 }),
      /changed/,
    );
    await rpc(admin, "save_menu", {
      action: "archive",
      id: newItem.id,
      version: 2,
    });
    await db.exec("set role anon");
    assert.equal(
      (
        await db.query("select id from public.menu_items where id=$1", [
          newItem.id,
        ])
      ).rows.length,
      0,
    );
    await db.exec("reset role");
    await rpc(admin, "save_menu", {
      action: "restore",
      id: newItem.id,
      version: 3,
    });
    await rpc(admin, "save_menu", {
      action: "category",
      id: "test-category",
      config: { en: "Test category", ar: "قسم تجريبي" },
      sort_order: 99,
      enabled: false,
    });
    const driver = "30000000-0000-4000-8000-000000000001";
    await db.query("insert into auth.users values($1)", [driver]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,'Driver','driver')",
      [driver],
    );
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Driver','+966500000000','Car','approved',false,array['10000000-0000-4000-8000-000000000001'::uuid])",
      [driver],
    );
    await as(
      driver,
      "select public.start_online_tracking(24.49,39.59,15,clock_timestamp())",
    );
    await as(driver, "select public.accept_order($1)", [id]);
    const track = async () =>
      (
        await as<{ r: { location: unknown } }>(
          customer,
          "select public.customer_tracking($1) r",
          [id],
        )
      ).rows[0].r.location;
    assert.equal(
      await track(),
      null,
      "customer cannot track before collection",
    );
    await as(driver, "select public.transition_order($1,'arrived')", [id]);
    await as(manager, "select public.confirm_driver_arrival($1)", [id]);
    await as(manager, "select public.mark_kitchen_ready($1)", [id]);
    await as(driver, "select public.collect_order($1)", [id]);
    const point = (await track()) as Record<string, unknown>;
    assert.equal(point.latitude, 24.49);
    assert.equal("session_id" in point, false);
    assert.equal(
      (
        await as(
          customer,
          "select driver_id from public.online_driver_locations",
        )
      ).rows.length,
      0,
      "customer cannot access the online driver fleet",
    );
    await db.exec(
      "update public.online_driver_locations set received_at=clock_timestamp()-interval '6 minutes'",
    );
    assert.equal(await track(), null, "expired GPS is hidden");
    await as(driver, "select public.transition_order($1,'out_for_delivery')", [
      id,
    ]);
    await as(driver, "select public.transition_order($1,'delivered','',9100)", [
      id,
    ]);
    assert.equal(
      await track(),
      null,
      "tracking ends with delivery, even if the driver stays online",
    );
  } finally {
    await db.close();
  }
});
