import type { NextRequest } from "next/server";
import { getDemoStore, demoUsers } from "./demo";
import { getServerClient, liveConfigured } from "./supabase";
import type { User } from "./types";

export async function requestContext(req: NextRequest) {
  if (!liveConfigured) {
    const id = req.headers.get("x-demo-user") ?? demoUsers[0].id;
    const user = getDemoStore().users.find((u) => u.id === id && u.active);
    if (!user) throw new Error("Sign in to continue.");
    return { user, db: null };
  }
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) throw new Error("Sign in to continue.");
  const db = getServerClient(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error("Sign in to continue.");
  const profile = await db
    .from("profiles")
    .select("id,name,role,active")
    .eq("id", data.user.id)
    .single();
  if (profile.error || !profile.data?.active)
    throw new Error("Your account is inactive or has not been provisioned.");
  return { user: profile.data as User, db };
}
