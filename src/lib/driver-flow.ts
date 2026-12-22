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
):
  | { action: "status"; status: OrderStatus; label: string }
  | { action: "pickup"; status?: never; label: string }
  | null {
  if (order.status === "assigned")
    return {
      action: "status",
      status: "arrived",
      label: "I’m at the restaurant",
    };
  if (
    order.status === "arrived" &&
    order.arrival_confirmed_at &&
    order.kitchen_status === "ready"
  ) {
    if (!order.picked_up_at)
      return { action: "pickup", label: "Food collected" };
    return {
      action: "status",
      status: "out_for_delivery",
      label: "Start delivery",
    };
  }
  if (order.status === "out_for_delivery")
    return {
      action: "status",
      status: "delivered",
      label: "Complete delivery",
    };
  return null;
}

export function driverJourney(
  order: Pick<
    Order,
    "status" | "kitchen_status" | "arrival_confirmed_at" | "picked_up_at"
  >,
) {
  if (order.status === "delivered")
    return {
      step: 5,
      phase: "delivered",
      title: "Delivery complete",
      description: "Your delivery earnings have been recorded.",
    };
  if (order.status === "out_for_delivery")
    return {
      step: 4,
      phase: "on_the_way",
      title: "On your way to the customer",
      description: "Follow the delivery route, then confirm the handover.",
    };
  if (order.picked_up_at)
    return {
      step: 4,
      phase: "collected",
      title: "Food collected. Ready to go?",
      description:
        "Check that you have the full order, then start your delivery.",
    };
  if (order.status === "arrived") {
    if (!order.arrival_confirmed_at)
      return {
        step: 1,
        phase: "arrival_pending",
        title: "Waiting for restaurant confirmation",
        description:
          "The manager has your arrival request. Check in at the counter; this screen updates automatically.",
      };
    if (order.kitchen_status !== "ready")
      return {
        step: 2,
        phase: "waiting_for_food",
        title: "You’re checked in. Food is preparing",
        description:
          "Your arrival is confirmed. We’ll let you know when the kitchen is ready.",
      };
    return {
      step: 3,
      phase: "ready_to_collect",
      title: "Your food is ready to collect",
      description:
        "Collect the full order from the counter, then tap Food collected.",
    };
  }
  return {
    step: 1,
    phase: "heading_to_restaurant",
    title: "Head to the restaurant",
    description:
      "Follow the pickup route and let the restaurant know when you arrive.",
  };
}

export function deliveryStatusLabel(order: Order) {
  if (order.status !== "arrived") return null;
  if (order.picked_up_at) return "Food collected";
  if (!order.arrival_confirmed_at) return "Arrival to confirm";
  return order.kitchen_status === "ready"
    ? "Ready to collect"
    : "Waiting for food";
}
