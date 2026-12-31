import { checkpointSql } from "./checkpoint-fixture";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("pickup sequence enforces branch confirmation, driver collection, no skipped stages and safe retries", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;",
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.exec(await readFile("supabase/seed.sql", "utf8"));
    const manager = "20000000-0000-4000-8000-000000000001";
    const otherManager = "20000000-0000-4000-8000-000000000003";
    const driver = "30000000-0000-4000-8000-000000000001";
    const otherDriver = "30000000-0000-4000-8000-000000000002";
    const branch = "10000000-0000-4000-8000-000000000001";
    const otherBranch = "10000000-0000-4000-8000-000000000002";
    for (const [id, role] of [
      [manager, "manager"],
      [otherManager, "manager"],
      [driver, "driver"],
      [otherDriver, "driver"],
    ]) {
      await db.query("insert into auth.users values($1)", [id]);
      await db.query(
        "insert into public.profiles(id,name,role) values($1,'Test person',$2)",
        [id, role],
      );
    }
    await db.query(
      "insert into public.manager_branches values($1,$2),($3,$4)",
      [manager, branch, otherManager, otherBranch],
    );
    for (const id of [driver, otherDriver])
      await db.query(
        "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids)values($1,'Test driver','+966500000000','Car','approved',true,$2)",
        [id, [branch]],
      );
    const as = async (id: string, sql: string, params: unknown[] = []) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await db.exec("set role authenticated");
      try {
        return await db.query<Record<string, unknown>>(sql, params);
      } finally {
        await db.exec("reset role");
      }
    };
    const create = async () => {
      const result = await as(manager, "select public.create_order($1) id", [
        {
          branch_id: branch,
          district: "Madinah",
          food_total: 10000,
          delivery_fee: 1500,
          payment: "cash",
          prep_minutes: 15,
          draft: false,
          external_reference: "",
          details: {
            customer_name: "Fictional customer",
            phone: "+966500000000",
            address: "Local test address",
            notes: "",
            latitude: 24.49,
            longitude: 39.58,
          },
        },
      ]);
      return result.rows[0].id as string;
    };
    const order = await create();
    await as(driver, "select public.accept_order($1)", [order]);
    await assert.rejects(
      as(driver, "select public.transition_order($1,'arrived')", [order]),
      /photo/,
    );
    await assert.rejects(
      as(otherDriver, checkpointSql("arrived"), [order]),
      /assigned driver/,
    );
    await assert.rejects(
      as(driver, "select public.submit_driver_checkpoint($1,'arrived','')", [
        order,
      ]),
      /photo/,
    );
    await assert.rejects(
      as(manager, "select public.confirm_driver_arrival($1)", [order]),
      /report arrival first/,
    );
    await assert.rejects(
      as(
        manager,
        "select public.transition_order($1,'arrived','Manager override')",
        [order],
      ),
      /Invalid transition/,
    );
    await assert.rejects(
      as(driver, "select public.collect_order($1)", [order]),
      /Arrival must be confirmed/,
    );
    await as(driver, checkpointSql("arrived"), [order]);
    await as(driver, checkpointSql("arrived"), [order]);
    const photos = async (id: string) =>
      (
        await as(id, "select public.read_checkpoint_photos($1) as photos", [
          order,
        ])
      ).rows[0].photos as { stage: string; photo: string }[];
    assert.deepEqual(
      (await photos(manager)).map((p) => p.stage),
      ["arrived"],
    );
    await assert.rejects(photos(otherManager), /managing this branch/);
    await assert.rejects(photos(otherDriver), /managing this branch/);
    await assert.rejects(
      as(driver, "select jpeg from private.driver_checkpoint_photos"),
      /permission denied/,
    );
    await assert.rejects(
      as(driver, "select public.confirm_driver_arrival($1)", [order]),
      /manager/,
    );
    await assert.rejects(
      as(otherManager, "select public.confirm_driver_arrival($1)", [order]),
      /manager/,
    );
    await as(manager, "select public.confirm_driver_arrival($1)", [order]);
    await as(manager, "select public.confirm_driver_arrival($1)", [order]);
    await assert.rejects(
      as(driver, "select public.collect_order($1)", [order]),
      /kitchen must be ready/,
    );
    await as(manager, "select public.mark_kitchen_ready($1)", [order]);
    await assert.rejects(
      as(driver, "select public.transition_order($1,'out_for_delivery')", [
        order,
      ]),
      /Invalid transition/,
    );
    await assert.rejects(
      as(manager, "select public.collect_order($1)", [order]),
      /assigned driver/,
    );
    await assert.rejects(
      as(otherDriver, "select public.collect_order($1)", [order]),
      /assigned driver/,
    );
    await assert.rejects(
      as(
        driver,
        "update public.orders set arrival_confirmed_at=now() where id=$1",
        [order],
      ),
      /permission denied/,
    );
    await as(driver, "select public.collect_order($1)", [order]);
    await as(driver, "select public.collect_order($1)", [order]);
    const events = await db.query<{ action: string }>(
      "select action from public.order_status_history where order_id=$1",
      [order],
    );
    assert.equal(
      events.rows.filter((e) => e.action === "Confirmed driver arrival").length,
      1,
    );
    assert.equal(
      events.rows.filter((e) => e.action === "Collected the food").length,
      1,
    );
    await assert.rejects(
      as(
        driver,
        "select public.transition_order($1,'awaiting_driver','Already have the food')",
        [order],
      ),
      /Invalid transition/,
    );
    await assert.rejects(
      as(
        manager,
        "select public.transition_order($1,'cancelled','Already have the food')",
        [order],
      ),
      /Invalid transition/,
    );
    await assert.rejects(
      as(driver, checkpointSql("delivered", 11500), [order]),
      /Invalid transition/,
    );
    await as(driver, "select public.transition_order($1,'out_for_delivery')", [
      order,
    ]);
    await assert.rejects(
      as(driver, checkpointSql("delivered", 1), [order]),
      /cash amount/,
    );
    assert.equal((await photos(manager)).length, 1);
    await assert.rejects(
      as(driver, "select public.transition_order($1,'delivered','',11500)", [
        order,
      ]),
      /photo/,
    );
    await as(driver, checkpointSql("delivered", 11500), [order]);
    await as(driver, checkpointSql("delivered", 11500), [order]);
    assert.equal(
      (
        await db.query(
          "select id from public.driver_earnings where order_id=$1",
          [order],
        )
      ).rows.length,
      1,
    );
    assert.deepEqual(
      (await photos(manager)).map((p) => p.stage),
      ["arrived", "delivered"],
    );
    assert.equal(
      (
        await db.query<{ busy: boolean }>(
          "select busy from public.drivers where id=$1",
          [driver],
        )
      ).rows[0].busy,
      false,
    );

    const released = await create();
    await as(driver, "select public.accept_order($1)", [released]);
    await as(driver, checkpointSql("arrived"), [released]);
    await as(manager, "select public.confirm_driver_arrival($1)", [released]);
    await as(
      driver,
      "select public.transition_order($1,'awaiting_driver','Vehicle issue')",
      [released],
    );
    const reset = (
      await db.query<{
        arrival_confirmed_at: string | null;
        picked_up_at: string | null;
      }>(
        "select arrival_confirmed_at,picked_up_at from public.orders where id=$1",
        [released],
      )
    ).rows[0];
    assert.equal(reset.arrival_confirmed_at, null);
    assert.equal(reset.picked_up_at, null);
    await as(otherDriver, "select public.accept_order($1)", [released]);
    await as(otherDriver, checkpointSql("arrived"), [released]);
    await as(manager, "select public.mark_kitchen_ready($1)", [released]);
    await assert.rejects(
      as(otherDriver, "select public.collect_order($1)", [released]),
      /Arrival must be confirmed/,
    );
    const privileges = await db.query<{
      confirm: boolean;
      collect: boolean;
      definer: boolean;
    }>(
      "select has_function_privilege('anon','public.confirm_driver_arrival(uuid)','execute') confirm,has_function_privilege('anon','public.collect_order(uuid)','execute') collect,exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef) definer",
    );
    assert.deepEqual(privileges.rows[0], {
      confirm: false,
      collect: false,
      definer: false,
    });
  } finally {
    await db.close();
  }
});
