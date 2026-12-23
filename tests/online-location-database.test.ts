import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("online GPS requires a fix; only owner/admin/assigned branch managers can read; offline and disabled accounts clear positions", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.exec(await readFile("supabase/seed.sql", "utf8"));
    const admin = "20000000-0000-4000-8000-000000000002",
      manager = "20000000-0000-4000-8000-000000000001",
      outside = "20000000-0000-4000-8000-000000000003";
    const driver = "30000000-0000-4000-8000-000000000001",
      other = "30000000-0000-4000-8000-000000000002";
    const branch = "10000000-0000-4000-8000-000000000001",
      otherBranch = "10000000-0000-4000-8000-000000000002";
    for (const [id, role] of [
      [admin, "admin"],
      [manager, "manager"],
      [outside, "manager"],
      [driver, "driver"],
      [other, "driver"],
    ]) {
      await db.query("insert into auth.users values($1)", [id]);
      await db.query(
        "insert into public.profiles(id,name,role) values($1,'Test',$2)",
        [id, role],
      );
    }
    await db.query(
      "insert into public.manager_branches values($1,$2),($3,$4)",
      [manager, branch, outside, otherBranch],
    );
    for (const id of [driver, other])
      await db.query(
        "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids) values($1,'Test','+966500000000','Car','approved',false,$2)",
        [id, [branch]],
      );
    const as = async <T>(id: string, sql: string, params: unknown[] = []) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await db.exec("set role authenticated");
      try {
        return await db.query<T>(sql, params);
      } finally {
        await db.exec("reset role");
      }
    };
    const start = async (id = driver) =>
      (
        await as<{ session: string }>(
          id,
          "select public.start_online_tracking(24.49,39.59,15,clock_timestamp()) session",
        )
      ).rows[0].session;
    const count = async (id: string) =>
      (
        await as<{ n: number }>(
          id,
          "select count(*)::int n from public.online_driver_locations",
        )
      ).rows[0].n;
    const report = async (session: string, id = driver) =>
      (
        await as<{ accepted: boolean }>(
          id,
          "select public.report_online_location($1,24.5,39.6,10,clock_timestamp()) accepted",
          [session],
        )
      ).rows[0].accepted;
    await assert.rejects(
      as(driver, "select public.set_availability(true)"),
      /Enable location/,
    );
    await assert.rejects(
      as(
        driver,
        "select public.start_online_tracking(91,39.59,15,clock_timestamp())",
      ),
      /recent GPS/,
    );
    await assert.rejects(
      as(
        driver,
        "select public.start_online_tracking(24.49,39.59,15,clock_timestamp()-interval '3 minutes')",
      ),
      /recent GPS/,
    );
    await assert.rejects(start(manager), /approved driver/);
    let session = await start();
    assert.equal(await count(admin), 1);
    assert.equal(await count(manager), 1);
    assert.equal(await count(driver), 1);
    assert.equal(await count(outside), 0);
    assert.equal(await count(other), 0);
    await assert.rejects(
      as(manager, "select session_id from public.online_driver_locations"),
      /permission denied/,
    );
    await assert.rejects(
      as(driver, "update public.online_driver_locations set latitude=1"),
      /permission denied/,
    );
    await db.exec("set role anon");
    await assert.rejects(
      db.query("select driver_id from public.online_driver_locations"),
      /permission denied/,
    );
    await assert.rejects(
      db.query(
        "select public.start_online_tracking(24.49,39.59,15,clock_timestamp())",
      ),
      /permission denied/,
    );
    await db.exec("reset role");
    assert.equal(await report(session), false, "rate-limits updates");
    await db.exec(
      "update public.online_driver_locations set received_at=clock_timestamp()-interval '6 seconds'",
    );
    assert.equal(
      await report(session, other),
      false,
      "cannot impersonate driver",
    );
    assert.equal(await report(session), true);
    const next = await start();
    await as(driver, "select public.stop_online_tracking($1)", [session]);
    assert.equal(
      await count(manager),
      1,
      "old session cannot stop replacement",
    );
    assert.equal(await report(session), false, "old session cannot publish");
    session = next;
    await db.exec(
      "update public.online_driver_locations set received_at=clock_timestamp()-interval '6 minutes'",
    );
    assert.equal(await count(manager), 0, "expired positions hidden");
    await as(driver, "select public.stop_online_tracking($1)", [session]);
    assert.equal(
      await report(session),
      false,
      "late fix cannot recreate stopped row",
    );
    assert.equal(
      (
        await db.query<{ online: boolean }>(
          "select online from public.drivers where id=$1",
          [driver],
        )
      ).rows[0].online,
      false,
    );
    session = await start();
    await as(driver, "select public.set_availability(false)");
    assert.equal(await count(manager), 0);
    await start();
    await as(admin, "select public.set_driver_approval($1,'suspended')", [
      driver,
    ]);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.online_driver_locations",
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(start(), /approved driver/);
    await as(admin, "select public.set_driver_approval($1,'approved')", [
      driver,
    ]);
    await start();
    await db.query("update public.profiles set active=false where id=$1", [
      driver,
    ]);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.online_driver_locations",
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await db.close();
  }
});
