import type { SupabaseClient } from "@supabase/supabase-js";
import { terminal, type Command, type Snapshot, type User } from "./types";
import { validateOrder } from "./validation";
import { isPhotoStage } from "./checkpoint-photo";

export async function liveSnapshot(
  db: SupabaseClient,
  user: User,
): Promise<Snapshot> {
  // RLS independently protects each resource; private details never join offer rows.
  const results = await Promise.all([
    db.from("branches").select("*"),
    db.from("orders").select("*").order("created_at", { ascending: false }),
    db.from("drivers").select("*"),
    db.from("order_private_details").select("*"),
    db
      .from("order_status_history")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30),
    db.from("driver_earnings").select("*"),
    db
      .from("order_items")
      .select("order_id,snapshot,position")
      .order("position"),
  ]);
  for (const result of results)
    if (result.error) throw new Error(result.error.message);
  const [branches, orders, drivers, details, activity, earnings, items] =
    results.map((r) => r.data ?? []);
  return {
    mode: "live",
    user,
    branches,
    orders: orders.map((o) => {
      const privateRow =
        user.role === "driver" &&
        (o.driver_id !== user.id || terminal(o.status))
          ? undefined
          : details.find((d) => d.order_id === o.id);
      return {
        ...o,
        items: items.filter((i) => i.order_id === o.id).map((i) => i.snapshot),
        food_total: privateRow?.food_total ?? 0,
        cash_collected: privateRow?.cash_collected ?? null,
        external_reference: privateRow?.external_reference ?? "",
        details: privateRow,
      };
    }),
    drivers,
    activity,
    earnings,
  };
}
export async function liveCommand(db: SupabaseClient, cmd: Command) {
  let result;
  switch (cmd.action) {
    case "create":
      validateOrder(cmd.order);
      result = await db.rpc("create_order", { input: cmd.order });
      break;
    case "accept":
      result = await db.rpc("accept_order", { target_order: cmd.order_id });
      break;
    case "review_customer":
      result = await db.rpc("review_customer_order", {
        target_order: cmd.order_id,
        accept_order: cmd.accept,
        customer_message: cmd.message || "",
      });
      break;
    case "status":
      if (isPhotoStage(cmd.status)) {
        result = await db.rpc("submit_driver_checkpoint", {
          target_order: cmd.order_id,
          next_status: cmd.status,
          photo: cmd.photo ?? "",
          collected: cmd.cash_collected ?? null,
        });
        break;
      }
      result = await db.rpc("transition_order", {
        target_order: cmd.order_id,
        next_status: cmd.status,
        change_reason: cmd.reason ?? "",
        collected: cmd.cash_collected ?? null,
      });
      break;
    case "kitchen":
      result = await db.rpc("mark_kitchen_ready", {
        target_order: cmd.order_id,
      });
      break;
    case "confirm_arrival":
      result = await db.rpc("confirm_driver_arrival", {
        target_order: cmd.order_id,
      });
      break;
    case "pickup":
      result = await db.rpc("collect_order", { target_order: cmd.order_id });
      break;
    case "broadcast":
      result = await db.rpc("publish_order", { target_order: cmd.order_id });
      break;
    case "decline":
      result = await db.rpc("decline_order", { target_order: cmd.order_id });
      break;
    case "availability":
      result = await db.rpc("set_availability", { is_online: cmd.online });
      break;
    case "driver_status":
      result = await db.rpc("set_driver_approval", {
        target_driver: cmd.driver_id,
        next_approval: cmd.approval,
      });
      break;
    default:
      throw new Error("Unknown action.");
  }
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
