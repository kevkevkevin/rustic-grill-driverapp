import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { PushJob } from "../src/lib/push";

test("customer alerts follow only owned orders, keep device keys private, and preserve independent staff opt-in", async () => {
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
      driver = "30000000-0000-4000-8000-000000000001",
      customer = "40000000-0000-4000-8000-000000000001",
      other = "40000000-0000-4000-8000-000000000002";
    const otherManager = "20000000-0000-4000-8000-000000000003";
    await db.query("insert into auth.users values($1)", [otherManager]);
    await db.query(
      "insert into public.profiles(id,name,role)values($1,'Other branch','manager')",
      [otherManager],
    );
    await db.query(
      "insert into public.manager_branches values($1,'10000000-0000-4000-8000-000000000002')",
      [otherManager],
    );
    for (const id of [admin, manager, driver, customer, other])
      await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,'Admin','admin'),($2,'Manager','manager'),($3,'Driver','driver')",
      [admin, manager, driver],
    );
    await db.query(
      "insert into public.manager_branches values($1,'10000000-0000-4000-8000-000000000001')",
      [manager],
    );
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Driver','+966500000000','Car','approved',false,array['10000000-0000-4000-8000-000000000001'::uuid])",
      [driver],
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
        await as<{ r: T }>(id, `select public.${name}($1::jsonb) r`, [
          JSON.stringify(input),
        ])
      ).rows[0].r;
    const subscription = (name: string) => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/" + name,
      keys: { p256dh: "B" + "a".repeat(86), auth: "b".repeat(22) },
    });
    const ownSub = subscription("customer-one"),
      otherSub = subscription("customer-two"),
      shared = subscription("staff-and-customer");
    await rpc(manager, "save_push_subscription", shared);
    await rpc(
      otherManager,
      "save_push_subscription",
      subscription("other-branch-manager"),
    );
    await assert.rejects(
      rpc(customer, "save_customer_push_subscription", ownSub),
      /profile first/,
    );
    for (const id of [customer, other, manager])
      await rpc(id, "save_customer", {
        name: "Fictional",
        phone: "+966500000000",
        city: "madinah",
        language: "en",
      });
    for (const [id, sub] of [
      [customer, ownSub],
      [other, otherSub],
    ] as const)
      await rpc(id, "save_customer_push_subscription", sub);
    assert.equal(
      (await as(customer, "select endpoint from public.push_subscriptions"))
        .rows.length,
      1,
    );
    await assert.rejects(
      as(customer, "select p256dh,auth_key from public.push_subscriptions"),
      /permission denied/,
    );
    await assert.rejects(
      as(customer, "select * from private.push_outbox"),
      /permission denied/,
    );
    await assert.rejects(
      rpc(customer, "save_push_subscription", ownSub),
      /Sign in/,
    );
    await assert.rejects(
      rpc(customer, "save_customer_push_subscription", {
        ...ownSub,
        endpoint: "https://127.0.0.1/private",
      }),
      /not supported/,
    );
    const token = "c".repeat(64);
    await db.query(
      "update private.push_settings set dispatch_hash=sha256(convert_to($1,'UTF8'))where id",
      [token],
    );
    await assert.rejects(
      as(customer, "select public.claim_push_jobs($1)", ["d".repeat(64)]),
      /authorization/,
    );
    const take = async () => {
      const jobs = (
        await as<{ r: PushJob[] }>(
          customer,
          "select public.claim_push_jobs($1) r",
          [token],
        )
      ).rows[0].r;
      for (const job of jobs)
        await as(customer, "select public.finish_push_job($1,$2,$3,201)", [
          token,
          job.id,
          job.lease,
        ]);
      return jobs;
    };
    await assert.rejects(
      as(customer, "select public.queue_customer_test_push($1)", [
        otherSub.endpoint,
      ]),
      /Enable notifications/,
    );
    await as(customer, "select public.queue_customer_test_push($1)", [
      ownSub.endpoint,
    ]);
    await assert.rejects(
      as(customer, "select public.queue_customer_test_push($1)", [
        ownSub.endpoint,
      ]),
      /Wait a minute/,
    );
    assert.deepEqual(
      (await take()).map((j) => [j.kind, j.subscription.endpoint]),
      [["customer_test", ownSub.endpoint]],
    );
    await rpc(admin, "save_menu", {
      action: "shop",
      city: "madinah",
      version: 1,
      delivery_fee: 1500,
      accepting_orders: true,
    });
    const address = await rpc<string>(customer, "save_customer_address", {
      label: "Hangout",
      city: "madinah",
      address: "Fictional test street",
      district: "Test district",
      notes: "Floor 2",
      latitude: 24.49,
      longitude: 39.59,
    });
    const order = await rpc<string>(customer, "place_customer_order", {
      city: "madinah",
      address_id: address,
      payment: "cash",
      checkout_key: "50000000-0000-4000-8000-000000000001",
      expected_total: 3500,
      expected_delivery_fee: 1500,
      lines: [{ item_id: "rustic-burger", quantity: 1, extras: [] }],
    });
    const branchJobs = await take();
    assert.deepEqual(
      branchJobs.map((j) => [j.kind, j.subscription.endpoint]),
      [["new_customer_order", shared.endpoint]],
      "only the ordered branch is alerted, before any driver broadcast",
    );
    await assert.rejects(
      as(manager, "select public.publish_order($1)", [order]),
      /Accept this online order/,
    );
    await assert.rejects(
      as(manager, "select public.mark_kitchen_ready($1)", [order]),
      /Accept this online order/,
    );
    for (const who of [customer, driver, otherManager])
      await assert.rejects(
        as(who, "select public.review_customer_order($1,true)", [order]),
        /assigned branch manager/,
      );
    const expectAlert = async (kind: string) => {
      const jobs = (await take()).filter((j) => j.kind.startsWith("customer_"));
      assert.deepEqual(
        jobs.map((j) => [j.kind, j.order_id, j.subscription.endpoint]),
        [[kind, order, ownSub.endpoint]],
      );
    };
    await as(manager, "select public.review_customer_order($1,true)", [order]);
    await expectAlert("customer_confirmed");
    await as(manager, "select public.review_customer_order($1,true)", [order]);
    assert.equal(
      (await take()).filter((j) => j.kind === "customer_confirmed").length,
      0,
      "acceptance retries do not duplicate customer alerts",
    );
    const acceptedAt = (
      await db.query<{ at: string }>(
        "select customer_confirmed_at::text at from public.orders where id=$1",
        [order],
      )
    ).rows[0].at;
    await as(manager, "select public.publish_order($1)", [order]);
    assert.equal(
      (
        await db.query<{ at: string }>(
          "select customer_confirmed_at::text at from public.orders where id=$1",
          [order],
        )
      ).rows[0].at,
      acceptedAt,
      "publication preserves the restaurant acceptance time",
    );
    assert.equal(
      (await take()).filter((j) => j.kind === "customer_confirmed").length,
      0,
      "publishing does not send a duplicate acceptance alert",
    );
    await as(
      driver,
      "select public.start_online_tracking(24.49,39.59,15,clock_timestamp())",
    );
    await as(driver, "select public.accept_order($1)", [order]);
    await as(driver, "select public.transition_order($1,'arrived')", [order]);
    await as(manager, "select public.confirm_driver_arrival($1)", [order]);
    await as(manager, "select public.mark_kitchen_ready($1)", [order]);
    await expectAlert("customer_ready");
    await as(driver, "select public.collect_order($1)", [order]);
    await expectAlert("customer_pickup");
    await as(driver, "select public.transition_order($1,'out_for_delivery')", [
      order,
    ]);
    await expectAlert("customer_on_way");
    await as(driver, "select public.transition_order($1,'delivered','',5000)", [
      order,
    ]);
    await expectAlert("customer_delivered");
    assert.equal(
      (await take()).filter((j) => j.kind.startsWith("customer_")).length,
      0,
      "no duplicate state alerts",
    );
    const rejectedOrder = await rpc<string>(customer, "place_customer_order", {
      city: "madinah",
      address_id: address,
      payment: "cash",
      checkout_key: "50000000-0000-4000-8000-000000000002",
      expected_total: 3500,
      expected_delivery_fee: 1500,
      lines: [{ item_id: "rustic-burger", quantity: 1, extras: [] }],
    });
    const restaurantMessage =
      "Sorry, the grill is closing. Please order again tomorrow.";
    await assert.rejects(
      as(manager, "select public.review_customer_order($1,false,'')", [
        rejectedOrder,
      ]),
      /rejection message/,
    );
    await assert.rejects(
      as(manager, "select public.review_customer_order($1,false,$2)", [
        rejectedOrder,
        "x".repeat(501),
      ]),
      /rejection message/,
    );
    await assert.rejects(
      as(otherManager, "select public.review_customer_order($1,false,$2)", [
        rejectedOrder,
        restaurantMessage,
      ]),
      /assigned branch manager/,
    );
    await as(manager, "select public.review_customer_order($1,false,$2)", [
      rejectedOrder,
      restaurantMessage,
    ]);
    await as(manager, "select public.review_customer_order($1,false,$2)", [
      rejectedOrder,
      restaurantMessage,
    ]);
    await assert.rejects(
      as(manager, "select public.publish_order($1)", [rejectedOrder]),
      /cannot be published/,
    );
    const rejectionJobs = await take();
    assert.equal(
      rejectionJobs.some(
        (j) => j.kind === "offer" || j.kind === "new_customer_order",
      ),
      false,
      "rejected orders never reach drivers, and stale branch alerts are suppressed",
    );
    assert.deepEqual(
      rejectionJobs
        .filter((j) => j.kind === "customer_rejected")
        .map((j) => [j.order_id, j.message, j.subscription.endpoint]),
      [[rejectedOrder, restaurantMessage, ownSub.endpoint]],
    );
    const receipt = (
      await as<{ r: { orders: { id: string; restaurant_message: string }[] } }>(
        customer,
        "select public.customer_snapshot() r",
      )
    ).rows[0].r.orders.find((o) => o.id === rejectedOrder);
    assert.equal(receipt?.restaurant_message, restaurantMessage);
    assert.equal(
      (
        await as(driver, "select id from public.orders where id=$1", [
          rejectedOrder,
        ])
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await as<{ r: { orders: unknown[] } }>(
          other,
          "select public.customer_snapshot() r",
        )
      ).rows[0].r.orders.length,
      0,
    );
    await rpc(manager, "save_push_subscription", shared);
    await rpc(manager, "save_customer_push_subscription", shared);
    const flags = async () =>
      (
        await as<{ staff_enabled: boolean; customer_enabled: boolean }>(
          manager,
          "select staff_enabled,customer_enabled from public.push_subscriptions where endpoint=$1",
          [shared.endpoint],
        )
      ).rows[0];
    assert.deepEqual(await flags(), {
      staff_enabled: true,
      customer_enabled: true,
    });
    await as(manager, "select public.queue_customer_test_push($1)", [
      shared.endpoint,
    ]);
    await as(manager, "select public.remove_customer_push_subscription($1)", [
      shared.endpoint,
    ]);
    assert.deepEqual(await flags(), {
      staff_enabled: true,
      customer_enabled: false,
    });
    assert.equal(
      (await take()).filter((j) => j.kind === "customer_test").length,
      0,
      "opting out suppresses already queued customer alerts while keeping staff opt-in",
    );
    await rpc(manager, "save_customer_push_subscription", shared);
    await as(manager, "select public.remove_push_subscription($1)", [
      shared.endpoint,
    ]);
    assert.deepEqual(await flags(), {
      staff_enabled: false,
      customer_enabled: true,
    });
    await as(other, "select public.remove_all_device_push($1)", [
      shared.endpoint,
    ]);
    assert.ok(
      await flags(),
      "another user cannot remove this browser's preferences",
    );
    await as(manager, "select public.remove_all_device_push($1)", [
      shared.endpoint,
    ]);
    assert.equal(await flags(), undefined);
    await assert.rejects(
      rpc(other, "save_customer_push_subscription", {
        ...ownSub,
        keys: { ...ownSub.keys, auth: "z".repeat(22) },
      }),
      /Resubscribe/,
    );
    await rpc(other, "save_customer_push_subscription", ownSub);
    assert.equal(
      (await as(customer, "select id from public.push_subscriptions")).rows
        .length,
      0,
      "shared browser binding moves only with valid subscription keys",
    );
    assert.equal(
      (
        await as<{ r: { orders: unknown[] } }>(
          other,
          "select public.customer_snapshot() r",
        )
      ).rows[0].r.orders.length,
      0,
    );
  } finally {
    await db.close();
  }
});
