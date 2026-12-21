import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.SUPABASE_SERVICE_ROLE_KEY,
  password = process.env.DEMO_USER_PASSWORD;
const resetPasswords = process.argv.includes("--reset-passwords");
if (!url || !key || !password || password.length < 8)
  throw new Error(
    "Set the Supabase URL, service-role key, and a DEMO_USER_PASSWORD of at least 8 characters in .env.local. Use a development project only.",
  );
const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const branches = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
];
const accounts = [
  { email: "admin@rustic.example", name: "Sara Ahmed", role: "admin" },
  { email: "manager@rustic.example", name: "Omar Al Rashid", role: "manager" },
  {
    email: "driver.01@rustic.example",
    name: "Faisal Al Qahtani",
    role: "driver",
  },
  { email: "driver.02@rustic.example", name: "Abdullah Ali", role: "driver" },
  {
    email: "driver.03@rustic.example",
    name: "Nawaf Khaled",
    role: "driver",
  },
];
const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};
const list = await db.auth.admin.listUsers({ perPage: 1000 });
check(list.error);
for (const account of accounts) {
  let user = list.data.users.find((u) => u.email === account.email);
  if (!user) {
    const result = await db.auth.admin.createUser({
      email: account.email,
      password,
      email_confirm: true,
    });
    check(result.error);
    user = result.data.user ?? undefined;
  } else if (resetPasswords) {
    check(
      (
        await db.auth.admin.updateUserById(user.id, {
          password,
          email_confirm: true,
        })
      ).error,
    );
  }
  if (!user) throw new Error(`Unable to provision ${account.email}`);
  // Roles live in protected profiles, never editable user_metadata.
  check(
    (
      await db.from("profiles").upsert({
        id: user.id,
        name: account.name,
        role: account.role,
        active: true,
      })
    ).error,
  );
  if (account.role === "manager")
    check(
      (
        await db
          .from("manager_branches")
          .upsert({ manager_id: user.id, branch_id: branches[0] })
      ).error,
    );
  if (account.role === "driver")
    check(
      (
        await db.from("drivers").upsert(
          {
            id: user.id,
            name: account.name,
            phone: "+966500000000",
            vehicle: "Motorcycle",
            approval: account.email.startsWith("driver.03")
              ? "pending"
              : "approved",
            online: false,
            busy: false,
            branch_ids: branches,
          },
          { onConflict: "id", ignoreDuplicates: true },
        )
      ).error,
    );
  console.log(`Ready: ${account.email} (${account.role})`);
}
console.log(
  `Development accounts are ready. Passwords and keys were not printed. ${resetPasswords ? "Requested sample passwords were applied." : "Existing passwords were preserved."}`,
);
