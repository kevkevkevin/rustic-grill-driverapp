import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
import { getDemoStore } from "@/lib/demo";

export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { user, db } = await requestContext(req);
    const id = req.nextUrl.searchParams.get("order_id") ?? "";
    if (user.role === "driver")
      return NextResponse.json(
        { error: "Only branch staff can view photos." },
        { status: 403, headers },
      );
    if (!db)
      return NextResponse.json(getDemoStore().readCheckpointPhotos(user, id), {
        headers,
      });
    const result = await db.rpc("read_checkpoint_photos", { target_order: id });
    if (result.error) throw new Error(result.error.message);
    return NextResponse.json(result.data, { headers });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not load photos.",
      },
      { status: 400, headers },
    );
  }
}
