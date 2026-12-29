import { NextRequest, NextResponse } from "next/server";
import { customerContext } from "@/lib/customer-context";
import { demoCommerce } from "@/lib/demo-commerce";
import { demoOnlineLocations } from "@/lib/demo-online-location";
import { getDemoStore } from "@/lib/demo";
import { BRANCH_LOCATIONS } from "@/lib/locations";
import { cityBranch } from "@/lib/store-types";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    const { db, id } = await customerContext(req);
    const target = req.nextUrl.searchParams.get("order_id");
    if (!target || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(target))
      throw new Error("Choose your order.");
    if (db) {
      const result = await db.rpc("customer_tracking", {
        target_order: target,
      });
      if (result.error) throw new Error(result.error.message);
      return NextResponse.json(result.data, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const order = demoCommerce.snapshot(id).orders.find((o) => o.id === target);
    if (!order) throw new Error("Choose your own order.");
    const source = getDemoStore().orders.find((o) => o.id === target)!;
    const admin = getDemoStore().users.find((u) => u.role === "admin")!;
    const location =
      order.picked_up_at &&
      ["arrived", "out_for_delivery"].includes(order.status)
        ? demoOnlineLocations
            .read(admin)
            .find((l) => l.driver_id === source.driver_id) || null
        : null;
    const branch = BRANCH_LOCATIONS.find(
      (b) => b.id === cityBranch[order.city],
    )!;
    return NextResponse.json(
      {
        location,
        pickup: { latitude: branch.latitude, longitude: branch.longitude },
        destination: {
          latitude: order.details.latitude,
          longitude: order.details.longitude,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Tracking unavailable.";
    return NextResponse.json(
      { error: message },
      { status: message.includes("Sign in") ? 401 : 400 },
    );
  }
}
