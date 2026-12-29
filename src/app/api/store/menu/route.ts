import { NextRequest, NextResponse } from "next/server";
import { publicStoreClient } from "@/lib/customer-context";
import { demoCommerce } from "@/lib/demo-commerce";
import { menuDocument } from "@/lib/menu-catalog";
import type { Catalog, City } from "@/lib/store-types";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    const city = req.nextUrl.searchParams.get("city") || "madinah";
    if (!["madinah", "makkah"].includes(city))
      throw new Error("Choose Madinah or Makkah.");
    const db = publicStoreClient();
    let catalog = demoCommerce.catalog;
    if (db) {
      const result = await db.rpc("shop_catalog");
      if (result.error) throw new Error(result.error.message);
      catalog = result.data as Catalog;
    }
    return NextResponse.json(
      { catalog, menu: menuDocument(catalog, city as City) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Menu unavailable." },
      { status: 400 },
    );
  }
}
