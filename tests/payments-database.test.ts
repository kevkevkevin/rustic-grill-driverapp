import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("verified sandbox checkout creates one prepaid TEST order, protects ownership, follows branch/driver sequencing, and never credits a real wallet", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;",
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.exec(await readFile("supabase/seed.sql", "utf8"));
    const customer = "40000000-0000-4000-8000-000000000001",
      other = "40000000-0000-4000-8000-000000000002";
    const manager = "20000000-0000-4000-8000-000000000001",
      driver = "30000000-0000-4000-8000-000000000001";
    const branch = "10000000-0000-4000-8000-000000000001";
    for (const who of [customer, other, manager, driver])
      await db.query("insert into auth.users values($1)", [who]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,'Manager','manager'),($2,'Driver','driver')",
      [manager, driver],
    );
    await db.query("insert into public.manager_branches values($1,$2)", [
      manager,
      branch,
    ]);
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Test driver','+966500000000','Car','approved',true,$2)",
      [driver, [branch]],
    );
    const as = async <T = Record<string, unknown>>(
      who: string,
      sql: string,
      params: unknown[] = [],
      role = "authenticated",
    ) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        who,
      ]);
      await db.exec(`set role ${role}`);
      try {
        return await db.query<T>(sql, params);
      } finally {
        await db.exec("reset role");
      }
    };
    for (const who of [customer, other])
      await as(who, "select public.save_customer($1)", [
        { name: "Fictional Customer", phone: "+966500000000", city: "madinah" },
      ]);
    const address = (
      await as(customer, "select public.save_customer_address($1) id", [
        {
          label: "Home",
          city: "madinah",
          address: "Fictional test street",
          district: "Test district",
          notes: "",
          latitude: 24.49,
          longitude: 39.59,
        },
      ])
    ).rows[0].id;
    await db.exec(
      "update public.shop_settings set delivery_fee=2000,accepting_orders=true where city='madinah'",
    );
    const input = {
      checkout_key: "51000000-0000-4000-8000-000000000001",
      city: "madinah",
      address_id: address,
      notes: "Fictional TEST",
      food_total: 3500,
      delivery_fee: 2000,
      items: [
        {
          item_id: "rustic",
          name: "Rustic",
          name_ar: "رستك",
          quantity: 1,
          unit_price: 3500,
          options: [],
          image: "/customer-menu/img/rustic-burger.webp",
        },
      ],
    };
    await assert.rejects(
      as(customer, "select public.prepare_test_checkout($1,$2)", [
        customer,
        input,
      ]),
      /permission denied/,
    );
    const prepare = async (value = input) =>
      (
        await as(
          customer,
          "select public.prepare_test_checkout($1,$2) id",
          [customer, value],
          "service_role",
        )
      ).rows[0].id as string;
    const checkout = await prepare();
    assert.equal(await prepare(), checkout);
    await assert.rejects(
      prepare({ ...input, notes: "Changed" }),
      /cart changed/,
    );
    await assert.rejects(
      as(other, "select public.customer_online_checkout($1)", [checkout]),
      /not found/,
    );
    await assert.rejects(
      as(customer, "select * from private.online_checkouts"),
      /permission denied/,
    );
    const payment = "52000000-0000-4000-8000-000000000001";
    const verify = async (
      status: string,
      amount = 5500,
      role = "service_role",
      pay = payment,
      target = checkout,
    ) =>
      (
        await as(
          customer,
          "select public.record_verified_test_payment($1,$2,$3,$4,now()) id",
          [target, pay, amount, status],
          role,
        )
      ).rows[0].id;
    await assert.rejects(
      verify("paid", 5500, "authenticated"),
      /permission denied/,
    );
    await assert.rejects(verify("paid", 100), /amount or time/);
    assert.equal(await verify("pending"), null);
    assert.equal(await verify("failed"), null);
    const before = (
      await db.query<{ n: number }>(
        "select count(*)::integer n from public.orders",
      )
    ).rows[0].n;
    const order = await verify("paid");
    assert.equal(await verify("paid"), order);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::integer n from public.orders",
        )
      ).rows[0].n,
      before + 1,
    );
    const row = (
      await db.query<{
        test_order: boolean;
        payment: string;
        reference: string;
        status: string;
      }>("select * from public.orders where id=$1", [order])
    ).rows[0];
    assert.equal(row.test_order, true);
    assert.equal(row.payment, "prepaid");
    assert.match(row.reference, /^TEST-RG-/);
    assert.equal(row.status, "draft");
    await assert.rejects(
      as(manager, "select public.publish_order($1)", [order]),
      /Accept this online order/,
    );
    await as(manager, "select public.review_customer_order($1,true,'')", [
      order,
    ]);
    await as(manager, "select public.publish_order($1)", [order]);
    await as(driver, "select public.accept_order($1)", [order]);
    await as(driver, "select public.transition_order($1,'arrived','',null)", [
      order,
    ]);
    await as(manager, "select public.confirm_driver_arrival($1)", [order]);
    await as(manager, "select public.mark_kitchen_ready($1)", [order]);
    await as(driver, "select public.collect_order($1)", [order]);
    await as(
      driver,
      "select public.transition_order($1,'out_for_delivery','',null)",
      [order],
    );
    await as(driver, "select public.transition_order($1,'delivered','',null)", [
      order,
    ]);
    await as(driver, "select public.transition_order($1,'delivered','',null)", [
      order,
    ]);
    assert.equal(
      (
        await db.query(
          "select * from public.driver_earnings where order_id=$1",
          [order],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from public.wallet_transactions")).rows.length,
      0,
    );
    const receipt = (
      await as<{
        r: { orders: { id: string; payment: string; test_order: boolean }[] };
      }>(customer, "select public.customer_snapshot() r")
    ).rows[0].r.orders.find((o) => o.id === order)!;
    assert.equal(receipt.payment, "prepaid");
    assert.equal(receipt.test_order, true);
    const otherCheckout = await prepare({
      ...input,
      checkout_key: "51000000-0000-4000-8000-000000000002",
    });
    await assert.rejects(
      verify("paid", 5500, "service_role", payment, otherCheckout),
      /Payment already used/,
    );
  } finally {
    await db.close();
  }
});
