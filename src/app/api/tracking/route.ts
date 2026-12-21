import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
import { demoTracking } from "@/lib/demo-tracking";
import { validTrackingFix, type TrackingCommand } from "@/lib/tracking";

export const dynamic = "force-dynamic";
const uuid = (value: unknown) =>
  typeof value === "string" &&
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (e: unknown) => {
  const message =
    e instanceof Error ? e.message : "Location sharing is unavailable.";
  return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
};
export async function GET(req: NextRequest) {
  try {
    const { user, db } = await requestContext(req),
      id = req.nextUrl.searchParams.get("order_id");
    if (!uuid(id)) return reply({ error: "Choose a delivery." }, 400);
    if (!db) return reply({ location: demoTracking.read(user, id!) });
    const result = await db
      .from("driver_locations")
      .select(
        "order_id,driver_id,latitude,longitude,accuracy,captured_at,received_at",
      )
      .eq("order_id", id)
      .maybeSingle();
    if (result.error) throw new Error(result.error.message);
    return reply({ location: result.data });
  } catch (e) {
    return fail(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { user, db } = await requestContext(req),
      input = (await req.json()) as TrackingCommand;
    if (user.role !== "driver")
      return reply(
        { error: "Only drivers can share their own location." },
        403,
      );
    if (
      !input ||
      !uuid(input.order_id) ||
      !["start", "report", "stop"].includes(input.action)
    )
      return reply({ error: "Choose a valid location action." }, 400);
    if (input.action !== "start" && !uuid(input.session_id))
      return reply({ error: "Start sharing your location first." }, 400);
    if (input.action === "report" && !validTrackingFix(input.fix))
      return reply({ error: "A recent, valid GPS position is required." }, 400);
    if (!db) return reply({ result: demoTracking.command(user, input) });
    const result =
      input.action === "start"
        ? await db.rpc("start_driver_tracking", {
            target_order: input.order_id,
          })
        : input.action === "stop"
          ? await db.rpc("stop_driver_tracking", {
              target_order: input.order_id,
              tracking_session: input.session_id,
            })
          : await db.rpc("report_driver_location", {
              target_order: input.order_id,
              tracking_session: input.session_id,
              lat: input.fix!.latitude,
              lon: input.fix!.longitude,
              accuracy_metres: input.fix!.accuracy,
              captured: input.fix!.captured_at,
            });
    if (result.error) throw new Error(result.error.message);
    return reply({ result: result.data });
  } catch (e) {
    return fail(e);
  }
}
