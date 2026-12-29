import { NextRequest, NextResponse, after } from "next/server";
import { customerContext } from "@/lib/customer-context";
import { demoCommerce } from "@/lib/demo-commerce";
import { dispatchPushJobs } from "@/lib/push-server";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: unknown) => {
  const message = error instanceof Error ? error.message : "Please try again.";
  return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
};
export async function GET(req: NextRequest) {
  try {
    const { db, id } = await customerContext(req);
    if (!db) return reply(demoCommerce.snapshot(id));
    const result = await db.rpc("customer_snapshot");
    if (result.error) throw new Error(result.error.message);
    if (result.data?.profile) after(() => dispatchPushJobs(db));
    return reply(result.data);
  } catch (error) {
    return fail(error);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { db, id } = await customerContext(req);
    const { action, input } = await req.json();
    if (
      !["profile", "address", "checkout"].includes(action) ||
      !input ||
      JSON.stringify(input).length > 60000
    )
      throw new Error("Choose a valid customer action.");
    if (!db) return reply({ result: demoCommerce.command(id, action, input) });
    const result = await db.rpc(
      action === "profile"
        ? "save_customer"
        : action === "address"
          ? "save_customer_address"
          : "place_customer_order",
      { input },
    );
    if (result.error) throw new Error(result.error.message);
    if (action === "checkout") after(() => dispatchPushJobs(db, true));
    return reply({ result: result.data });
  } catch (error) {
    return fail(error);
  }
}
