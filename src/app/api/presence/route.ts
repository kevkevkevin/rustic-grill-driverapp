import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
import { demoOnlineLocations } from "@/lib/demo-online-location";
import { validTrackingFix } from "@/lib/tracking";
import type { OnlineLocationCommand } from "@/lib/online-location";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Location sharing is unavailable.";
  return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
};
export async function GET(req: NextRequest) {
  try {
    const { user, db } = await requestContext(req);
    if (!db) return reply({ locations: demoOnlineLocations.read(user) });
    const result = await db
      .from("online_driver_locations")
      .select("driver_id,latitude,longitude,accuracy,captured_at,received_at");
    if (result.error) throw new Error(result.error.message);
    return reply({ locations: result.data });
  } catch (e) {
    return fail(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    const { user, db } = await requestContext(req);
    if (user.role !== "driver")
      return reply(
        { error: "Only drivers can share their own location." },
        403,
      );
    const input = (await req.json()) as OnlineLocationCommand;
    if (!input || !["start", "report", "stop"].includes(input.action))
      return reply({ error: "Choose a valid location action." }, 400);
    if (
      input.action !== "start" &&
      (typeof input.session_id !== "string" ||
        !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(input.session_id))
    )
      return reply({ error: "Start sharing your location first." }, 400);
    if (input.action !== "stop" && !validTrackingFix(input.fix))
      return reply({ error: "A recent, valid GPS position is required." }, 400);
    if (!db) return reply({ result: demoOnlineLocations.command(user, input) });
    const fix = input.fix;
    const result =
      input.action === "stop"
        ? await db.rpc("stop_online_tracking", {
            tracking_session: input.session_id,
          })
        : await db.rpc(
            input.action === "start"
              ? "start_online_tracking"
              : "report_online_location",
            {
              ...(input.action === "report"
                ? { tracking_session: input.session_id }
                : {}),
              lat: fix!.latitude,
              lon: fix!.longitude,
              accuracy_metres: fix!.accuracy,
              captured: fix!.captured_at,
            },
          );
    if (result.error) throw new Error(result.error.message);
    return reply({ result: result.data });
  } catch (e) {
    return fail(e);
  }
}
