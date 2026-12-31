import { checkpointSql } from "./checkpoint-fixture";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("driver GPS is limited to an active assigned session, branch staff and owner; stops cannot be undone by late fixes", async (t) => {
  const db = new PGlite();
  const admin = "20000000-0000-4000-8000-000000000002",
    manager = "20000000-0000-4000-8000-000000000001",
    otherManager = "20000000-0000-4000-8000-000000000003";
  const d1 = "30000000-0000-4000-8000-000000000001",
    d2 = "30000000-0000-4000-8000-000000000002",
    branch = "10000000-0000-4000-8000-000000000001",
    otherBranch = "10000000-0000-4000-8000-000000000002";
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
  );
  for (const file of (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
  await db.exec(await readFile("supabase/seed.sql", "utf8"));
  for (const [id, role] of [
    [admin, "admin"],
    [manager, "manager"],
    [otherManager, "manager"],
    [d1, "driver"],
    [d2, "driver"],
  ]) {
    await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.profiles(id,name,role) values($1,'Test person',$2)",
      [id, role],
    );
  }
  await db.query("insert into public.manager_branches values($1,$2),($3,$4)", [
    manager,
    branch,
    otherManager,
    otherBranch,
  ]);
  for (const id of [d1, d2])
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Driver','+966500000000','Car','approved',true,$2)",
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
  const make = async () =>
    (
      await as<{ id: string }>(
        admin,
        "select public.create_order($1::jsonb) id",
        [
          JSON.stringify({
            branch_id: branch,
            district: "Madinah",
            food_total: 10000,
            delivery_fee: 1500,
            payment: "prepaid",
            prep_minutes: 0,
            draft: false,
            external_reference: "",
            details: {
              customer_name: "Test",
              phone: "+966500000000",
              address: "Fictional test street",
              notes: "",
              latitude: 24.49,
              longitude: 39.59,
            },
          }),
        ],
      )
    ).rows[0].id;
  const order = await make();
  const start = async (id = d1) =>
    (
      await as<{ session: string }>(
        id,
        "select public.start_driver_tracking($1) session",
        [order],
      )
    ).rows[0].session;
  const report = async (
    session: string,
    time = new Date().toISOString(),
    id = d1,
  ) =>
    (
      await as<{ accepted: boolean }>(
        id,
        "select public.report_driver_location($1,$2,24.49,39.59,15,$3) accepted",
        [order, session, time],
      )
    ).rows[0].accepted;
  const count = async (id: string) =>
    (
      await as<{ n: number }>(
        id,
        "select count(*)::int n from public.driver_locations",
      )
    ).rows[0].n;
  await assert.rejects(start(), /active assigned/);
  await as(d1, "select public.accept_order($1)", [order]);
  let session = await start();
  assert.equal(await report(session), true);
  await t.test(
    "RLS and column grants hide GPS and session IDs from other drivers, branches and anonymous users",
    async () => {
      assert.equal(await count(manager), 1);
      assert.equal(await count(admin), 1);
      assert.equal(await count(d1), 1);
      assert.equal(await count(d2), 0);
      assert.equal(await count(otherManager), 0);
      await assert.rejects(start(d2), /active assigned/);
      await assert.rejects(
        report(session, new Date().toISOString(), d2),
        /active assigned/,
      );
      await assert.rejects(
        as(manager, "select session_id from public.driver_locations"),
        /permission denied/,
      );
      await assert.rejects(
        as(d1, "update public.driver_locations set latitude=10"),
        /permission denied/,
      );
      await db.exec("set role anon");
      try {
        await assert.rejects(
          db.query("select latitude from public.driver_locations"),
          /permission denied/,
        );
      } finally {
        await db.exec("reset role");
      }
    },
  );
  await t.test(
    "GPS validation rejects stale/future fixes and out-of-order updates",
    async () => {
      await assert.rejects(
        report(session, new Date(Date.now() - 180000).toISOString()),
        /recent, valid GPS/,
      );
      await assert.rejects(
        report(session, new Date(Date.now() + 60000).toISOString()),
        /recent, valid GPS/,
      );
      await assert.rejects(
        as(
          d1,
          "select public.report_driver_location($1,$2,91,39,5,clock_timestamp())",
          [order, session],
        ),
        /recent, valid GPS/,
      );
      assert.equal(
        await report(session),
        false,
        "updates are throttled on the server",
      );
      await db.query(
        "update public.driver_locations set received_at=clock_timestamp()-interval '6 minutes' where order_id=$1",
        [order],
      );
      assert.equal(await count(manager), 0, "expired GPS is not readable");
      assert.equal(
        await report(session),
        true,
        "a fresh signal restores visibility",
      );
      await db.query(
        "update public.driver_locations set received_at=clock_timestamp()-interval '6 seconds' where order_id=$1",
        [order],
      );
      assert.equal(
        await report(session, new Date(Date.now() - 60000).toISOString()),
        false,
        "an older GPS sample cannot move the driver backwards",
      );
    },
  );
  await t.test(
    "stop and restart reject callbacks from a replaced session",
    async () => {
      await as(d1, "select public.stop_driver_tracking($1,$2)", [
        order,
        session,
      ]);
      assert.equal(await report(session), false);
      assert.equal(await count(manager), 0);
      const old = session;
      session = await start();
      assert.equal(await report(old), false);
      await as(d1, "select public.stop_driver_tracking($1,$2)", [order, old]);
      assert.equal(
        await report(session),
        true,
        "late old stop cannot remove the new session",
      );
    },
  );
  await t.test(
    "completion, release, suspension and account disabling remove stored GPS",
    async () => {
      await db.query(
        "update public.drivers set approval='suspended' where id=$1",
        [d1],
      );
      assert.equal(await count(manager), 0);
      assert.equal(
        (await db.query("select order_id from public.driver_locations")).rows
          .length,
        0,
      );
      await db.query(
        "update public.drivers set approval='approved' where id=$1",
        [d1],
      );
      session = await start();
      await report(session);
      await db.query("update public.profiles set active=false where id=$1", [
        d1,
      ]);
      assert.equal(await count(manager), 0);
      await db.query("update public.profiles set active=true where id=$1", [
        d1,
      ]);
      session = await start();
      await report(session);
      await as(
        d1,
        "select public.transition_order($1,'awaiting_driver','Vehicle problem')",
        [order],
      );
      assert.equal(await count(manager), 0);
      await as(d1, "select public.accept_order($1)", [order]);
      session = await start();
      await report(session);
      await as(manager, "select public.mark_kitchen_ready($1)", [order]);
      await as(d1, checkpointSql("arrived"), [order]);
      await as(manager, "select public.confirm_driver_arrival($1)", [order]);
      await as(d1, "select public.collect_order($1)", [order]);
      await as(d1, "select public.transition_order($1,'out_for_delivery')", [
        order,
      ]);
      assert.equal(await count(manager), 1);
      await as(d1, checkpointSql("delivered"), [order]);
      assert.equal(await count(manager), 0);
      await assert.rejects(report(session), /active assigned/);
      assert.equal(
        (await db.query("select order_id from public.driver_locations")).rows
          .length,
        0,
      );
      assert.equal(
        (
          await db.query(
            "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef",
          )
        ).rows.length,
        0,
      );
    },
  );
  await db.close();
});
