import assert from "node:assert/strict";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const password = process.env.DEMO_USER_PASSWORD;
if (!url || !key || !password)
  throw new Error("Load the configured .env.local first.");

for (const [email, role, approval] of [
  ["admin@rustic.example", "admin", null],
  ["manager@rustic.example", "manager", null],
  ["driver.01@rustic.example", "driver", "approved"],
  ["driver.02@rustic.example", "driver", "approved"],
  ["driver.03@rustic.example", "driver", "pending"],
] as const) {
  const db: SupabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed for ${email}: ${error.message}`);
  assert.ok(data.user);
  const profile = await db
    .from("profiles")
    .select("role,active")
    .eq("id", data.user.id)
    .single();
  assert.equal(profile.error, null);
  assert.equal(profile.data!.role, role);
  assert.equal(profile.data!.active, true);
  if (approval) {
    const driver = await db
      .from("drivers")
      .select("approval")
      .eq("id", data.user.id)
      .single();
    assert.equal(driver.error, null);
    assert.equal(driver.data!.approval, approval);
  }
  await db.auth.signOut({ scope: "local" });
  console.log(
    `Verified sign-in and role: ${email} (${role}${approval ? `, ${approval}` : ""})`,
  );
}
