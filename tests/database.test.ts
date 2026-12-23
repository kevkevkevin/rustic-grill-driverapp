import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("PostgreSQL migration enforces dispatch, RLS privacy, atomic accounting and restricted roles", async (t) => {
  const db = new PGlite();
  const manager = "20000000-0000-4000-8000-000000000001",
    admin = "20000000-0000-4000-8000-000000000002",
    d1 = "30000000-0000-4000-8000-000000000001",
    d2 = "30000000-0000-4000-8000-000000000002",
    branch = "10000000-0000-4000-8000-000000000001",
    otherBranch = "10000000-0000-4000-8000-000000000002";
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
  );
  await db.exec(
    await readFile(
      "supabase/migrations/20261214090256_dispatch_foundation.sql",
      "utf8",
    ),
  );
  // Exercise upgrading existing branch rows, including their original identities.
  await db.exec(
    "insert into public.branches(id,name,district,address) values ('10000000-0000-4000-8000-000000000001','Old branch one','Old district','Old address'),('10000000-0000-4000-8000-000000000002','Old branch two','Old district','Old address')",
  );
  await db.exec(
    await readFile(
      "supabase/migrations/20261220102213_branch_locations.sql",
      "utf8",
    ),
  );
  for (const file of (await readdir("supabase/migrations"))
    .filter(
      (f) => f.endsWith(".sql") && f > "20261220102213_branch_locations.sql",
    )
    .sort())
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
  await db.exec(await readFile("supabase/seed.sql", "utf8"));
  const updatedBranches = await db.query<{
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  }>("select id,name,latitude,longitude from public.branches order by id");
  assert.equal(updatedBranches.rows.length, 2);
  assert.equal(updatedBranches.rows[0].id, branch);
  assert.equal(updatedBranches.rows[0].name, "Madinah");
  assert.equal(updatedBranches.rows[0].latitude, 24.48851729676658);
  assert.equal(updatedBranches.rows[0].longitude, 39.5838065382131);
  assert.equal(updatedBranches.rows[1].id, otherBranch);
  assert.equal(updatedBranches.rows[1].name, "Makkah");
  assert.equal(updatedBranches.rows[1].latitude, 21.35951433484116);
  assert.equal(updatedBranches.rows[1].longitude, 39.8759662541971);
  for (const [id, name, role] of [
    [manager, "Manager", "manager"],
    [admin, "Admin", "admin"],
    [d1, "Driver One", "driver"],
    [d2, "Driver Two", "driver"],
  ]) {
    await db.query("insert into auth.users(id) values($1)", [id]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,$2,$3)",
      [id, name, role],
    );
  }
  await db.query("insert into public.manager_branches values($1,$2)", [
    manager,
    branch,
  ]);
  for (const id of [d1, d2])
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Test Driver','+966500000000','Car','approved',true,$2)",
      [id, [branch, otherBranch]],
    );
  const as = async <T>(id: string, sql: string, params: unknown[] = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
    try {
      return await db.query<T>(sql, params);
    } finally {
      await db.exec("reset role");
    }
  };
  const input = (b = branch, payment = "cash") => ({
    branch_id: b,
    district: "Madinah",
    food_total: 12500,
    delivery_fee: 1500,
    payment,
    prep_minutes: 15,
    draft: false,
    external_reference: "TEST",
    details: {
      customer_name: "Fictional Customer",
      phone: "+966500000000",
      address: "Test address, unit 2",
      notes: "Private instructions",
      latitude: 24.493517,
      longitude: 39.588807,
    },
  });
  const make = async (b = branch, payment = "cash") =>
    (
      await as<{ id: string }>(
        manager,
        "select public.create_order($1::jsonb) as id",
        [JSON.stringify(input(b, payment))],
      )
    ).rows[0].id;
  const order = await make();
  await db.exec(
    await readFile(
      "supabase/migrations/20261220114132_delivery_area_preview.sql",
      "utf8",
    ),
  );
  const second = await make();
  await t.test(
    "map migration backfills coarse areas and maintains them on private pin changes",
    async () => {
      for (const id of [order, second]) {
        const row = (
          await as<{
            delivery_area_latitude: number;
            delivery_area_longitude: number;
          }>(
            d1,
            "select delivery_area_latitude,delivery_area_longitude from public.orders where id=$1",
            [id],
          )
        ).rows[0];
        assert.equal(row.delivery_area_latitude, 24.49);
        assert.equal(row.delivery_area_longitude, 39.59);
      }
      await db.query(
        "update public.order_private_details set latitude=24.53,longitude=39.61 where order_id=$1",
        [second],
      );
      assert.equal(
        (
          await db.query<{ delivery_area_latitude: number }>(
            "select delivery_area_latitude from public.orders where id=$1",
            [second],
          )
        ).rows[0].delivery_area_latitude,
        24.53,
      );
      await db.query(
        "update public.order_private_details set latitude=null,longitude=null where order_id=$1",
        [second],
      );
      const cleared = (
        await db.query<{
          delivery_area_latitude: number | null;
          delivery_area_longitude: number | null;
        }>(
          "select delivery_area_latitude,delivery_area_longitude from public.orders where id=$1",
          [second],
        )
      ).rows[0];
      assert.equal(cleared.delivery_area_latitude, null);
      assert.equal(cleared.delivery_area_longitude, null);
      await assert.rejects(
        as(
          d1,
          "update public.orders set delivery_area_latitude=24 where id=$1",
          [order],
        ),
        /permission denied/,
      );
    },
  );
  await t.test(
    "offers do not expose private details or the customer payment amount",
    async () => {
      assert.equal(
        (await as(d1, "select * from public.order_private_details")).rows
          .length,
        0,
      );
      const offer = (
        await as<Record<string, unknown>>(
          d1,
          "select * from public.orders where id=$1",
          [order],
        )
      ).rows[0];
      assert.ok(offer);
      assert.equal("food_total" in offer, false);
      assert.equal("external_reference" in offer, false);
      assert.equal("latitude" in offer, false);
      assert.equal("longitude" in offer, false);
      assert.equal(offer.delivery_area_latitude, 24.49);
      assert.equal(offer.delivery_area_longitude, 39.59);
      assert.equal(
        (await as(d1, "select * from public.branches")).rows.length,
        2,
      );
    },
  );
  await t.test("exclusive acceptance and winner retries", async () => {
    await as(d1, "select public.accept_order($1)", [order]);
    await assert.rejects(
      as(d2, "select public.accept_order($1)", [order]),
      /already been taken/,
    );
    await assert.rejects(
      as(d1, "select public.accept_order($1)", [second]),
      /current delivery/,
    );
    await as(d1, "select public.accept_order($1)", [order]);
    assert.equal(
      (
        await as(
          d1,
          "select * from public.order_private_details where order_id=$1",
          [order],
        )
      ).rows.length,
      1,
    );
    assert.equal(
      (
        await as(
          d2,
          "select * from public.order_private_details where order_id=$1",
          [order],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (await as(d2, "select * from public.orders where id=$1", [order])).rows
        .length,
      0,
    );
    await assert.rejects(
      db.query(
        "insert into public.order_assignments(order_id,driver_id,earnings_amount,rate_basis_points) values($1,$2,1200,8000)",
        [second, d1],
      ),
      /one_active_assignment_per_driver/,
    );
    await assert.rejects(
      db.query(
        "insert into public.order_assignments(order_id,driver_id,earnings_amount,rate_basis_points) values($1,$2,1200,8000)",
        [order, d2],
      ),
      /one_active_assignment_per_order/,
    );
  });
  await t.test("branch and role boundaries", async () => {
    await assert.rejects(make(otherBranch), /do not manage/);
    await assert.rejects(
      as(manager, "select public.set_driver_approval($1,'suspended')", [d2]),
      /Only an admin/,
    );
    await assert.rejects(
      as(d1, "update public.profiles set role='admin' where id=$1", [d1]),
      /permission denied/,
    );
    assert.equal(
      (await as(manager, "select * from public.branches")).rows.length,
      1,
    );
  });
  await t.test(
    "manager pickup, ready gate, offline assignment preservation, and one credit on retries",
    async () => {
      await assert.rejects(
        as(d1, "select public.transition_order($1,'out_for_delivery')", [
          order,
        ]),
        /kitchen must be ready/,
      );
      await as(manager, "select public.mark_kitchen_ready($1)", [order]);
      await as(d1, "select public.transition_order($1,'arrived')", [order]);
      await as(manager, "select public.confirm_driver_arrival($1)", [order]);
      await as(d1, "select public.collect_order($1)", [order]);
      await assert.rejects(
        as(manager, "select public.transition_order($1,'out_for_delivery')", [
          order,
        ]),
        /reason/,
      );
      await as(
        manager,
        "select public.transition_order($1,'out_for_delivery','Counter handover')",
        [order],
      );
      await as(d1, "select public.set_availability(false)");
      assert.equal(
        (
          await as(
            d1,
            "select * from public.order_private_details where order_id=$1",
            [order],
          )
        ).rows.length,
        1,
      );
      await db.query(
        "update public.commission_rules set driver_basis_points=5000 where branch_id=$1",
        [branch],
      );
      await assert.rejects(
        as(d1, "select public.transition_order($1,'delivered','',100)", [
          order,
        ]),
        /full cash/,
      );
      await as(d1, "select public.transition_order($1,'delivered','',14000)", [
        order,
      ]);
      await as(d1, "select public.transition_order($1,'delivered','',14000)", [
        order,
      ]);
      assert.equal(
        (
          await as(
            d1,
            "select * from public.order_private_details where order_id=$1",
            [order],
          )
        ).rows.length,
        0,
      );
      const credits = await db.query<{ amount: number }>(
        "select amount from public.driver_earnings where order_id=$1",
        [order],
      );
      assert.equal(credits.rows.length, 1);
      assert.equal(credits.rows[0].amount, 1200);
      assert.equal(
        (await db.query("select * from public.wallet_transactions")).rows
          .length,
        1,
      );
      assert.equal(
        (
          await db.query<{ online: boolean; busy: boolean }>(
            "select online,busy from public.drivers where id=$1",
            [d1],
          )
        ).rows[0].busy,
        false,
      );
      assert.equal(
        (
          await db.query<{ online: boolean }>(
            "select online from public.drivers where id=$1",
            [d1],
          )
        ).rows[0].online,
        false,
      );
    },
  );
  await t.test(
    "suspended accounts, released offers, prepaid completion, and audited overrides",
    async () => {
      await as(admin, "select public.set_driver_approval($1,'suspended')", [
        d2,
      ]);
      await assert.rejects(
        as(d2, "select public.accept_order($1)", [second]),
        /approved/,
      );
      assert.equal(
        (await as(d2, "select * from public.orders")).rows.length,
        0,
      );
      await as(admin, "select public.set_driver_approval($1,'approved')", [d2]);
      await as(
        d2,
        "select public.start_online_tracking(24.49,39.59,15,clock_timestamp())",
      );
      await as(d2, "select public.decline_order($1)", [second]);
      assert.equal(
        (await as(d2, "select * from public.orders where id=$1", [second])).rows
          .length,
        0,
      );
      await as(manager, "select public.publish_order($1)", [second]);
      await as(d2, "select public.accept_order($1)", [second]);
      await as(
        d2,
        "select public.transition_order($1,'awaiting_driver','Flat tire')",
        [second],
      );
      assert.equal(
        (
          await db.query<{ driver_id: null }>(
            "select driver_id from public.orders where id=$1",
            [second],
          )
        ).rows[0].driver_id,
        null,
      );
      const prepaid = await make(branch, "prepaid");
      assert.equal(
        (
          await db.query<{ offer_earnings: number }>(
            "select offer_earnings from public.orders where id=$1",
            [prepaid],
          )
        ).rows[0].offer_earnings,
        750,
        "new offers quote the updated rate",
      );
      await as(d2, "select public.accept_order($1)", [prepaid]);
      await as(manager, "select public.mark_kitchen_ready($1)", [prepaid]);
      await as(d2, "select public.transition_order($1,'arrived')", [prepaid]);
      await as(manager, "select public.confirm_driver_arrival($1)", [prepaid]);
      await as(d2, "select public.collect_order($1)", [prepaid]);
      await as(d2, "select public.transition_order($1,'out_for_delivery')", [
        prepaid,
      ]);
      await as(d2, "select public.transition_order($1,'delivered')", [prepaid]);
      assert.equal(
        (
          await db.query<{ cash_collected: number }>(
            "select cash_collected from public.order_private_details where order_id=$1",
            [prepaid],
          )
        ).rows[0].cash_collected,
        0,
      );
      assert.equal(
        (
          await db.query(
            "select * from public.order_status_history where reason='Counter handover'",
          )
        ).rows.length,
        1,
      );
    },
  );
  await t.test(
    "all exposed tables enable RLS; no public function is security definer",
    async () => {
      assert.equal(
        (
          await db.query(
            "select tablename from pg_tables where schemaname='public' and not rowsecurity",
          )
        ).rows.length,
        0,
      );
      assert.equal(
        (
          await db.query(
            "select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef",
          )
        ).rows.length,
        0,
      );
    },
  );
  await db.close();
});
