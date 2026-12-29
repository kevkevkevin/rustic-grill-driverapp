import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getServerClient, liveConfigured } from "./supabase";
export function publicStoreClient() {
  return liveConfigured
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        },
      )
    : null;
}
export async function customerContext(req: NextRequest) {
  if (!liveConfigured)
    return {
      db: null,
      id:
        req.headers.get("x-demo-customer") ||
        "40000000-0000-4000-8000-000000000001",
    };
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) throw new Error("Sign in to continue.");
  const db = getServerClient(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error("Sign in to continue.");
  return { db, id: data.user.id };
}
