import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
import { demoCommerce } from "@/lib/demo-commerce";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: NextRequest) {
  try {
    const { user, db } = await requestContext(req);
    if (user.role !== "admin")
      return reply({ error: "Only an admin can change the menu." }, 403);
    if (!db) return reply(demoCommerce.catalog);
    const r = await db.rpc("shop_catalog");
    if (r.error) throw new Error(r.error.message);
    return reply(r.data);
  } catch (e) {
    return reply(
      { error: e instanceof Error ? e.message : "Please sign in." },
      401,
    );
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { user, db } = await requestContext(req);
    if (user.role !== "admin")
      return reply({ error: "Only an admin can change the menu." }, 403);
    const input = await req.json();
    if (JSON.stringify(input).length > 30000)
      throw new Error("Menu item is too large.");
    if (!db) {
      demoCommerce.saveMenu(input);
      return reply({ ok: true });
    }
    const r = await db.rpc("save_menu", { input });
    if (r.error) throw new Error(r.error.message);
    return reply({ ok: true });
  } catch (e) {
    return reply(
      { error: e instanceof Error ? e.message : "Could not save menu." },
      400,
    );
  }
}
