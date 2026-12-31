import { checkpointJpeg } from "../tests/checkpoint-fixture";
// Explicit opt-in integration run: creates disposable deliveries in the supplied
// development Supabase project. Uses separate Auth clients for true HTTP races.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  password = process.env.DEMO_USER_PASSWORD;
if (
  process.env.RUSTIC_TEST_PROJECT !== "development" ||
  !url ||
  !key ||
  !password
)
  throw new Error(
    "Load .env.local and set RUSTIC_TEST_PROJECT=development to opt in to live tests against a disposable development project.",
  );
const client = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
async function signIn(email: string) {
  const db = client();
  const { data, error } = await db.auth.signInWithPassword({
    email,
    password: password!,
  });
  if (error) throw error;
  return { db, id: data.user!.id };
}
const manager = await signIn("manager@rustic.example"),
  admin = await signIn("admin@rustic.example"),
  one = await signIn("driver.01@rustic.example"),
  two = await signIn("driver.02@rustic.example");
async function call(
  db: SupabaseClient,
  name: string,
  input: Record<string, unknown> = {},
) {
  const result = await db.rpc(name, input);
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const orderInput = {
  branch_id: "10000000-0000-4000-8000-000000000001",
  district: "Integration test district",
  food_total: 12500,
  delivery_fee: 1500,
  payment: "cash",
  prep_minutes: 10,
  draft: false,
  external_reference: "INTEGRATION TEST",
  details: {
    customer_name: "Fictional Test Customer",
    phone: "+966500000000",
    address: "Disposable test address",
    notes: "Automated integration test",
    latitude: null,
    longitude: null,
  },
};
const orderIds: string[] = [];
try {
  const gps = {
    lat: 24.49,
    lon: 39.59,
    accuracy_metres: 15,
    captured: new Date().toISOString(),
  };
  await call(one.db, "start_online_tracking", gps);
  await call(two.db, "start_online_tracking", gps);
  const first = await call(manager.db, "create_order", { input: orderInput });
  orderIds.push(first);
  const before = await two.db
    .from("order_private_details")
    .select("*")
    .eq("order_id", first);
  assert.equal(before.error, null);
  assert.equal(before.data!.length, 0);
  const race = await Promise.allSettled([
    call(one.db, "accept_order", { target_order: first }),
    call(two.db, "accept_order", { target_order: first }),
  ]);
  assert.equal(
    race.filter((r) => r.status === "fulfilled").length,
    1,
    "exactly one driver must win",
  );
  const winner = race[0].status === "fulfilled" ? one : two,
    loser = winner === one ? two : one;
  const hidden = await loser.db
    .from("order_private_details")
    .select("*")
    .eq("order_id", first);
  assert.equal(hidden.error, null);
  assert.equal(hidden.data!.length, 0);
  await call(winner.db, "accept_order", { target_order: first });
  await call(manager.db, "mark_kitchen_ready", { target_order: first });
  await call(winner.db, "submit_driver_checkpoint", {
    photo: checkpointJpeg,
    target_order: first,
    next_status: "arrived",
  });
  await call(manager.db, "confirm_driver_arrival", { target_order: first });
  await call(winner.db, "collect_order", { target_order: first });
  await call(manager.db, "transition_order", {
    target_order: first,
    next_status: "out_for_delivery",
    change_reason: "Integration manager pickup",
  });
  await call(winner.db, "set_availability", { is_online: false });
  const reconnect = await winner.db
    .from("order_private_details")
    .select("order_id")
    .eq("order_id", first);
  assert.equal(reconnect.data!.length, 1);
  await call(winner.db, "submit_driver_checkpoint", {
    photo: checkpointJpeg,
    target_order: first,
    next_status: "delivered",
    collected: 14000,
  });
  await call(winner.db, "submit_driver_checkpoint", {
    photo: checkpointJpeg,
    target_order: first,
    next_status: "delivered",
    collected: 14000,
  });
  assert.equal(
    (
      await winner.db
        .from("order_private_details")
        .select("*")
        .eq("order_id", first)
    ).data!.length,
    0,
  );
  assert.equal(
    (await winner.db.from("driver_earnings").select("*").eq("order_id", first))
      .data!.length,
    1,
  );
  const a = await call(manager.db, "create_order", { input: orderInput }),
    b = await call(manager.db, "create_order", { input: orderInput });
  orderIds.push(a, b);
  await call(winner.db, "set_availability", { is_online: true });
  const double = await Promise.allSettled([
    call(winner.db, "accept_order", { target_order: a }),
    call(winner.db, "accept_order", { target_order: b }),
  ]);
  assert.equal(
    double.filter((r) => r.status === "fulfilled").length,
    1,
    "one driver cannot hold two active assignments",
  );
  await call(admin.db, "set_driver_approval", {
    target_driver: loser.id,
    next_approval: "suspended",
  });
  await assert.rejects(call(loser.db, "set_availability", { is_online: true }));
  await assert.rejects(
    call(manager.db, "create_order", {
      input: {
        ...orderInput,
        branch_id: "10000000-0000-4000-8000-000000000002",
      },
    }),
  );
  console.log(
    "PASS: true concurrent claims, one active job, losing-driver API privacy, repeat completion, manager pickup, reconnect, suspension, cross-branch access.",
  );
} finally {
  for (const id of orderIds) {
    const result = await admin.db
      .from("orders")
      .select("status")
      .eq("id", id)
      .single();
    if (
      result.data &&
      !["delivered", "cancelled", "out_for_delivery"].includes(
        result.data.status,
      )
    )
      await admin.db.rpc("transition_order", {
        target_order: id,
        next_status: "cancelled",
        change_reason: "Integration test cleanup",
      });
  }
  await admin.db.rpc("set_driver_approval", {
    target_driver: one.id,
    next_approval: "approved",
  });
  await admin.db.rpc("set_driver_approval", {
    target_driver: two.id,
    next_approval: "approved",
  });
  for (const actor of [one, two])
    await actor.db.rpc("set_availability", { is_online: false });
  for (const actor of [manager, admin, one, two])
    await actor.db.auth.signOut({ scope: "local" });
}
