"use client";
import { getBrowserClient } from "./supabase";
export async function storeRequest<T>(
  path: string,
  input?: object,
  signal?: AbortSignal,
) {
  const db = getBrowserClient();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (db) {
    const { data } = await db.auth.getSession();
    if (data.session)
      headers.Authorization = `Bearer ${data.session.access_token}`;
  } else headers["x-demo-customer"] = "40000000-0000-4000-8000-000000000001";
  const response = await fetch(path, {
    method: input ? "POST" : "GET",
    headers,
    body: input ? JSON.stringify(input) : undefined,
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data as T;
}
