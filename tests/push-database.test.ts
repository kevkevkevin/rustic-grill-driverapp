import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { PushJob } from "../src/lib/push";

test("phone push subscriptions and durable queue enforce ownership, eligible recipients, expiry and retry leases", async (t) => {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
  );
  for (const file of (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
  await db.exec(await readFile("supabase/seed.sql", "utf8"));
  const admin = "20000000-0000-4000-8000-000000000002",
    manager = "20000000-0000-4000-8000-000000000001",
    otherManager = "20000000-0000-4000-8000-000000000003",
    d1 = "30000000-0000-4000-8000-000000000001",
    d2 = "30000000-0000-4000-8000-000000000002",
    pending = "30000000-0000-4000-8000-000000000003",
    branch = "10000000-0000-4000-8000-000000000001",
    otherBranch = "10000000-0000-4000-8000-000000000002";
  for (const [id, role] of [
    [admin, "admin"],
    [manager, "manager"],
    [otherManager, "manager"],
    [d1, "driver"],
    [d2, "driver"],
    [pending, "driver"],
  ]) {
    await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.profiles(id,name,role)values($1,'Test person',$2)",
      [id, role],
    );
  }
  await db.query("insert into public.manager_branches values($1,$2),($3,$4)", [
    manager,
    branch,
    otherManager,
    otherBranch,
  ]);
  for (const [id, b, approval] of [
    [d1, branch, "approved"],
    [d2, otherBranch, "approved"],
    [pending, branch, "pending"],
  ])
    await db.query(
      "insert into public.drivers(id,name,phone,vehicle,approval,online,branch_ids)values($1,'Driver','+966500000000','Car',$2,true,$3)",
      [id, approval, [b]],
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
  const sub = (id: string) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
    keys: { p256dh: "B" + "a".repeat(86), auth: "b".repeat(22) },
  });
  for (const id of [admin, manager, otherManager, d1, d2, pending])
    await as(id, "select public.save_push_subscription($1::jsonb)", [
      JSON.stringify(sub(id)),
    ]);
  const token = "a".repeat(64);
  await db.query(
    "update private.push_settings set dispatch_hash=sha256(convert_to($1,'UTF8'))where id",
    [token],
  );
  const claim = async (secret = token) =>
    (
      await as<{ jobs: PushJob[] }>(
        manager,
        "select public.claim_push_jobs($1)jobs",
        [secret],
      )
    ).rows[0].jobs;
  const finish = async (job: PushJob, status = 201) =>
    as(manager, "select public.finish_push_job($1,$2,$3,$4)", [
      token,
      job.id,
      job.lease,
      status,
    ]);
  const create = async () =>
    (
      await as<{ id: string }>(
        manager,
        "select public.create_order($1::jsonb)id",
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
              customer_name: "PRIVATE CUSTOMER",
              phone: "+966500000000",
              address: "PRIVATE ADDRESS",
              notes: "PRIVATE NOTE",
              latitude: 24.49,
              longitude: 39.59,
            },
          }),
        ],
      )
    ).rows[0].id;
  await t.test(
    "devices are private and only browser push hosts can be registered",
    async () => {
      assert.equal(
        (await as(d1, "select endpoint from public.push_subscriptions")).rows
          .length,
        1,
      );
      assert.equal(
        (await as(admin, "select endpoint from public.push_subscriptions")).rows
          .length,
        1,
        "admin cannot enumerate other device endpoints",
      );
      await assert.rejects(
        as(d1, "select auth_key from public.push_subscriptions"),
        /permission denied/,
      );
      await assert.rejects(
        as(
          d1,
          "insert into public.push_subscriptions(user_id,endpoint,p256dh,auth_key)values($1,'x','x','x')",
          [d1],
        ),
        /permission denied/,
      );
      await assert.rejects(
        as(d1, "select public.save_push_subscription($1::jsonb)", [
          JSON.stringify({
            ...sub(d1),
            endpoint: "https://127.0.0.1/internal",
          }),
        ]),
        /not supported/,
      );
      await as(d2, "select public.remove_push_subscription($1)", [
        sub(d1).endpoint,
      ]);
      assert.equal(
        (await as(d1, "select id from public.push_subscriptions")).rows.length,
        1,
        "another user cannot unsubscribe this device",
      );
      await assert.rejects(claim("wrong"), /authorization required/);
      await assert.rejects(
        as(d1, "select * from private.push_outbox"),
        /permission denied/,
      );
    },
  );
  const order = await create();
  await t.test(
    "new offers target only eligible approved drivers and the order's branch staff",
    async () => {
      const jobs = await claim();
      assert.equal(jobs.length, 3);
      assert.equal(jobs.filter((j) => j.kind === "offer").length, 1);
      assert.equal(
        jobs.find((j) => j.kind === "offer")!.subscription.endpoint,
        sub(d1).endpoint,
      );
      assert.ok(
        jobs
          .filter((j) => j.kind === "staff")
          .every((j) =>
            [sub(admin).endpoint, sub(manager).endpoint].includes(
              j.subscription.endpoint,
            ),
          ),
      );
      assert.equal(
        (await claim()).length,
        0,
        "a second worker cannot claim the same leased jobs",
      );
      for (const job of jobs) await finish(job);
    },
  );
  await t.test(
    "claimed jobs are rechecked after acceptance and kitchen alerts go only to the assigned driver",
    async () => {
      await as(d1, "select public.accept_order($1)", [order]);
      await as(manager, "select public.mark_kitchen_ready($1)", [order]);
      const jobs = await claim();
      assert.equal(
        jobs.some((j) => j.kind === "offer"),
        false,
      );
      const ready = jobs.filter((j) => j.kind === "ready");
      assert.equal(ready.length, 1);
      assert.equal(ready[0].subscription.endpoint, sub(d1).endpoint);
      for (const job of jobs) await finish(job);
    },
  );
  await t.test(
    "temporary failures retry with a fresh lease; stale acknowledgements cannot complete the retry",
    async () => {
      await as(d1, "select public.queue_test_push($1)", [sub(d1).endpoint]);
      const job = (await claim())[0];
      assert.equal(job.kind, "test");
      await finish(job, 503);
      assert.equal((await claim()).length, 0);
      await db.query(
        "update private.push_outbox set available_at=now()-interval'1 second'where id=$1",
        [job.id],
      );
      const retry = (await claim())[0];
      assert.notEqual(retry.lease, job.lease);
      assert.equal(retry.attempts, 2);
      await finish(job, 201);
      assert.equal(
        (
          await db.query<{ finished_at: null }>(
            "select finished_at from private.push_outbox where id=$1",
            [job.id],
          )
        ).rows[0].finished_at,
        null,
      );
      await finish(retry, 201);
      await assert.rejects(
        as(d1, "select public.queue_test_push($1)", [sub(d1).endpoint]),
        /Wait a minute/,
      );
    },
  );
  await t.test(
    "expired devices and messages are removed; signed-out readers cannot access subscriptions",
    async () => {
      await as(d2, "select public.queue_test_push($1)", [sub(d2).endpoint]);
      const gone = (await claim())[0];
      await finish(gone, 410);
      assert.equal(
        (await as(d2, "select id from public.push_subscriptions")).rows.length,
        0,
      );
      await as(admin, "select public.queue_test_push($1)", [
        sub(admin).endpoint,
      ]);
      await db.exec(
        "update private.push_outbox set expires_at=now()-interval'1 second'where kind='test'",
      );
      assert.equal((await claim()).length, 0);
      await db.exec("set role anon");
      try {
        await assert.rejects(
          db.query("select endpoint from public.push_subscriptions"),
          /permission denied/,
        );
      } finally {
        await db.exec("reset role");
      }
      assert.equal(
        (
          await db.query(
            "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.prosecdef",
          )
        ).rows.length,
        0,
      );
    },
  );
  await db.close();
});
