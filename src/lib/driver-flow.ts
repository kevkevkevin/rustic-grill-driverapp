import { terminal, type Order, type OrderStatus, type Snapshot } from "./types";

export function driverJobs(data: Snapshot) {
  return {
    // Assigned jobs stay visible across midnight and while offline.
    active: data.orders.find(
      (o) =>
        o.driver_id === data.user.id &&
        ["assigned", "arrived", "out_for_delivery"].includes(o.status),
    ),
    offers: data.orders.filter((o) => o.status === "awaiting_driver"),
    history: data.orders
      .filter((o) => o.driver_id === data.user.id && terminal(o.status))
      .sort(
        (a, b) =>
          new Date(b.completed_at ?? b.created_at).getTime() -
          new Date(a.completed_at ?? a.created_at).getTime(),
      ),
  };
}

export function driverNextStep(
  order: Order,
): { status: OrderStatus; label: string } | null {
  if (order.status === "assigned")
    return { status: "arrived", label: "I’m at the restaurant" };
  if (order.status === "arrived" && order.kitchen_status === "ready")
    return { status: "out_for_delivery", label: "Confirm pickup" };
  if (order.status === "out_for_delivery")
    return { status: "delivered", label: "Complete delivery" };
  return null;
}
