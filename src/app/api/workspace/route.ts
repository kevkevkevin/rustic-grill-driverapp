import { after, NextRequest, NextResponse } from "next/server";
import { getDemoStore } from "@/lib/demo";
import { liveCommand, liveSnapshot } from "@/lib/live";
import { requestContext as context } from "@/lib/request-context";
import type { Command } from "@/lib/types";
import { dispatchPushJobs } from "@/lib/push-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const fail = (error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Something went wrong.";
  return NextResponse.json(
    { error: message },
    {
      status: message.includes("Sign in") ? 401 : 400,
      headers: { "Cache-Control": "no-store" },
    },
  );
};
export async function GET(req: NextRequest) {
  try {
    const { user, db } = await context(req);
    if (db) after(() => dispatchPushJobs(db));
    return NextResponse.json(
      db ? await liveSnapshot(db, user) : getDemoStore().snapshot(user),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
export async function POST(req: NextRequest) {
  try {
    // Bearer tokens (or the fictional demo header) are supplied explicitly, never
    // by cookies. Fetch Metadata remains reliable behind local preview proxies.
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return NextResponse.json(
        { error: "Cross-site requests are not allowed." },
        { status: 403 },
      );
    const { user, db } = await context(req);
    const input = (await req.json()) as Command;
    if (!input || typeof input.action !== "string")
      throw new Error("Choose an action.");
    const result = db
      ? await liveCommand(db, input)
      : getDemoStore().command(user, input);
    if (db) after(() => dispatchPushJobs(db, true));
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return fail(error);
  }
}
