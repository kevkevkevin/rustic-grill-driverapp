"use client";
import { getBrowserClient } from "./supabase";
export async function apiRequest<T>(
  path: string,
  input?: object,
  signal?: AbortSignal,
): Promise<T> {
  const db = getBrowserClient(),
    headers: Record<string, string> = { "Content-Type": "application/json" };
  if (db) {
    const { data } = await db.auth.getSession();
    if (!data.session) throw new Error("Sign in to continue.");
    headers.Authorization = `Bearer ${data.session.access_token}`;
  } else
    headers["x-demo-user"] =
      sessionStorage.getItem("rustic-demo-user") ||
      localStorage.getItem("rustic-demo-user") ||
      "20000000-0000-4000-8000-000000000002";
  const response = await fetch(path, {
    method: input ? "POST" : "GET",
    headers,
    body: input ? JSON.stringify(input) : undefined,
    signal: signal ?? AbortSignal.timeout(15000),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Could not connect. Please try again.");
  return result as T;
}
