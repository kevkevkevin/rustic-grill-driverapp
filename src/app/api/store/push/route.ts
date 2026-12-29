import { after, NextRequest, NextResponse } from "next/server";
import { customerContext } from "@/lib/customer-context";
import { pushConfigured, dispatchPushJobs } from "@/lib/push-server";
import { validPushSubscription, safePushEndpoint } from "@/lib/push";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { db, id } = await customerContext(req),
      body = await req.json();
    if (body?.action === "config")
      return reply({
        enabled: !!db && pushConfigured(),
        publicKey: db && pushConfigured() ? process.env.VAPID_PUBLIC_KEY : null,
      });
    if (!db)
      return reply(
        { error: "Phone alerts are available in the connected customer site." },
        400,
      );
    if (body?.action === "subscribe") {
      if (!pushConfigured())
        return reply(
          { error: "Phone notifications are not connected yet." },
          503,
        );
      if (!validPushSubscription(body.subscription))
        return reply(
          { error: "This browser push subscription is not supported." },
          400,
        );
      const result = await db.rpc("save_customer_push_subscription", {
        subscription: body.subscription,
      });
      if (result.error) throw new Error(result.error.message);
      return reply({ enabled: true });
    }
    if (
      !["status", "unsubscribe", "test"].includes(body?.action) ||
      !safePushEndpoint(body.endpoint)
    )
      return reply(
        { error: "Choose this device's notification subscription." },
        400,
      );
    if (body.action === "status") {
      const result = await db
        .from("push_subscriptions")
        .select("id")
        .eq("endpoint", body.endpoint)
        .eq("user_id", id)
        .eq("customer_enabled", true)
        .maybeSingle();
      if (result.error) throw new Error(result.error.message);
      return reply({ enabled: !!result.data });
    }
    const result = await db.rpc(
      body.action === "test"
        ? "queue_customer_test_push"
        : body.all
          ? "remove_all_device_push"
          : "remove_customer_push_subscription",
      { device_endpoint: body.endpoint },
    );
    if (result.error) throw new Error(result.error.message);
    if (body.action === "test") after(() => dispatchPushJobs(db, true));
    if (body.action === "unsubscribe") {
      const remaining = await db.rpc("push_device_in_use", {
        device_endpoint: body.endpoint,
      });
      if (remaining.error) throw new Error(remaining.error.message);
      return reply({ ok: true, keepBrowserSubscription: !!remaining.data });
    }
    return reply({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Notification settings could not update.";
    return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
  }
}
