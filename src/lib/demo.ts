import { randomUUID } from "node:crypto";
import {
  terminal,
  type Activity,
  type Branch,
  type Command,
  type Driver,
  type Earning,
  type Order,
  type Snapshot,
  type User,
} from "./types";
import { validateOrder } from "./validation";
import { BRANCH_LOCATIONS } from "./locations";
import { deliveryArea } from "./maps";

export const branchIds = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
];
export const demoUsers: User[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    name: "Omar Al Rashid",
    role: "manager",
    active: true,
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    name: "Sara Ahmed",
    role: "admin",
    active: true,
  },
  ...[
    "Faisal Al Qahtani",
    "Abdullah Ali",
    "Mohammed Salem",
    "Khalid Hassan",
    "Ahmed Nasser",
    "Yousef Omar",
    "Saad Abdullah",
    "Ibrahim Saleh",
    "Nawaf Khaled",
    "Bader Saeed",
  ].map((name, i) => ({
    id: `30000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    name,
    role: "driver" as const,
    active: true,
  })),
];

export class DemoStore {
  private checkpointPhotos = new Map<
    string,
    import("./checkpoint-photo").CheckpointPhoto[]
  >();
  readCheckpointPhotos(user: User, orderId: string) {
    const order = this.orders.find((o) => o.id === orderId);
    this.assertUser(user);
    if (
      !order ||
      user.role === "driver" ||
      !this.canManage(user, order.branch_id)
    )
      throw new Error(
        "Only staff managing this branch can view checkpoint photos.",
      );
    return this.checkpointPhotos.get(orderId) ?? [];
  }
  users = structuredClone(demoUsers);
  branches: Branch[] = structuredClone(BRANCH_LOCATIONS);
  drivers: Driver[] = this.users
    .filter((u) => u.role === "driver")
    .map((u, i) => ({
      id: u.id,
      name: u.name,
      phone: `+9665000000${String(i).padStart(2, "0")}`,
      vehicle: i % 3 ? "Motorcycle" : "Car",
      approval: i > 7 ? "pending" : "approved",
      online: i < 7,
      busy: i >= 2 && i <= 6,
      branch_ids: branchIds,
    }));
  orders: Order[] = [];
  activity: Activity[] = [];
  earnings: Earning[] = [];
  declined = new Set<string>();
  constructor() {
    const districts = [
      "Madinah",
      "Madinah",
      "Makkah",
      "Madinah",
      "Madinah",
      "Makkah",
      "Madinah",
      "Madinah",
    ];
    const names = [
      "Noura Al Harbi",
      "Abdulrahman Ali",
      "Lina Mohammed",
      "Fahad Al Otaibi",
      "Reem Abdullah",
      "Sultan Ahmed",
      "Hessa Khalid",
      "Turki Al Dosari",
    ];
    for (let i = 0; i < 24; i++) {
      const status =
        i < 3
          ? "awaiting_driver"
          : i < 5
            ? "assigned"
            : i < 8
              ? "out_for_delivery"
              : "delivered";
      const driver = i >= 3 ? this.drivers[i < 8 ? i - 1 : i % 8] : null;
      const created_at = new Date(
        Date.now() - (i + 2) * 7 * 60000,
      ).toISOString();
      const order: Order = {
        id: `40000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        reference: `RG-${1089 - i}`,
        branch_id: branchIds[i % 3 === 2 ? 1 : 0],
        district: districts[i % 8],
        status,
        kitchen_status: i === 0 || i === 3 ? "preparing" : "ready",
        food_total: [14500, 9800, 21000, 7600, 13200, 18500, 8900, 16400][
          i % 8
        ],
        delivery_fee: i % 3 ? 1500 : 1800,
        payment: i % 3 ? "prepaid" : "cash",
        prep_minutes: 15,
        created_at,
        driver_id: driver?.id ?? null,
        accepted_earnings: driver
          ? Math.round((i % 3 ? 1500 : 1800) * 0.8)
          : null,
        completed_at:
          status === "delivered"
            ? new Date(
                new Date(created_at).getTime() + 25 * 60000,
              ).toISOString()
            : null,
        cash_collected:
          status === "delivered" && i % 3 === 0
            ? [14500, 9800, 21000, 7600, 13200, 18500, 8900, 16400][i % 8] +
              1800
            : null,
        external_reference: "",
        details: {
          customer_name: names[i % 8],
          phone: "+966500000000",
          address: `${10 + i} Example Street, Building ${i + 1}, Apartment 4`,
          notes: i % 2 ? "Please call on arrival." : "Leave with reception.",
          latitude:
            this.branches[i % 3 === 2 ? 1 : 0].latitude! + (i + 1) * 0.001,
          longitude:
            this.branches[i % 3 === 2 ? 1 : 0].longitude! + (i + 1) * 0.001,
        },
      };
      this.orders.push(order);
      if (status === "delivered")
        this.earnings.push({
          id: randomUUID(),
          order_id: order.id,
          driver_id: driver!.id,
          amount: order.accepted_earnings!,
          created_at: order.completed_at!,
        });
    }
    this.log(
      this.orders[5],
      this.users.find((u) => u.id === this.orders[5].driver_id)!,
      "Picked up the order",
    );
    this.log(this.orders[1], this.users[0], "Marked the kitchen ready");
    this.log(
      this.orders[3],
      this.users.find((u) => u.id === this.orders[3].driver_id)!,
      "Accepted the delivery",
    );
    this.log(this.orders[0], this.users[0], "Published a new order");
  }
  log(order: Order, actor: User, action: string, reason = "") {
    this.activity.unshift({
      id: randomUUID(),
      order_id: order.id,
      reference: order.reference,
      actor: actor.name,
      action,
      reason,
      created_at: new Date().toISOString(),
    });
  }
  assertUser(user: User) {
    if (!this.users.some((u) => u.id === user.id && u.active))
      throw new Error("Your account is suspended.");
  }
  canManage(user: User, branch: string) {
    return (
      user.role === "admin" ||
      (user.role === "manager" && branch === branchIds[0])
    );
  }
  snapshot(user: User): Snapshot {
    this.assertUser(user);
    const driver = this.drivers.find((d) => d.id === user.id);
    const orders = this.orders
      .filter((o) =>
        user.role !== "driver"
          ? this.canManage(user, o.branch_id)
          : driver?.approval === "approved" &&
            (o.driver_id === user.id ||
              (driver.online &&
                !driver.busy &&
                driver.branch_ids.includes(o.branch_id) &&
                o.status === "awaiting_driver" &&
                !this.declined.has(`${user.id}:${o.id}`))),
      )
      .map((o) => {
        const copy = structuredClone(o);
        delete copy.customer_id;
        const area = deliveryArea(o.details);
        copy.delivery_area_latitude = area?.latitude ?? null;
        copy.delivery_area_longitude = area?.longitude ?? null;
        if (
          user.role === "driver" &&
          (o.driver_id !== user.id ||
            terminal(o.status) ||
            driver?.approval !== "approved")
        ) {
          delete copy.details;
          delete copy.items;
          copy.food_total = 0;
          copy.cash_collected = null;
          copy.external_reference = "";
        }
        return copy;
      });
    const visibleIds = new Set(orders.map((o) => o.id));
    return structuredClone({
      mode: "demo",
      user,
      branches: this.branches.filter(
        (b) => user.role !== "manager" || this.canManage(user, b.id),
      ),
      orders,
      drivers: this.drivers.filter(
        (d) => user.role !== "driver" || d.id === user.id,
      ),
      activity: this.activity
        .filter((a) => visibleIds.has(a.order_id))
        .slice(0, 30),
      earnings: this.earnings.filter((e) =>
        user.role === "driver"
          ? e.driver_id === user.id
          : this.canManage(
              user,
              this.orders.find((o) => o.id === e.order_id)!.branch_id,
            ),
      ),
    });
  }
  command(user: User, cmd: Command) {
    this.assertUser(user);
    const driver = this.drivers.find((d) => d.id === user.id);
    if (cmd.action === "availability") {
      if (!driver || driver.approval !== "approved")
        throw new Error("An approved driver account is required.");
      driver.online = !!cmd.online;
      return;
    }
    if (cmd.action === "driver_status") {
      if (user.role !== "admin")
        throw new Error("Only an admin can approve or suspend drivers.");
      if (
        !["approved", "rejected", "suspended", "pending"].includes(cmd.approval)
      )
        throw new Error("Invalid approval status.");
      const target = this.drivers.find((d) => d.id === cmd.driver_id);
      if (!target) throw new Error("Driver not found.");
      if (target.busy && cmd.approval !== "approved")
        throw new Error(
          "Resolve this driver's active delivery before suspending them.",
        );
      target.approval = cmd.approval;
      if (cmd.approval !== "approved") target.online = false;
      return;
    }
    if (cmd.action === "create") {
      validateOrder(cmd.order);
      if (!this.canManage(user, cmd.order.branch_id))
        throw new Error("You do not manage this branch.");
      const { draft, details, ...input } = cmd.order;
      const order: Order = {
        ...input,
        id: randomUUID(),
        reference: `RG-${1090 + this.orders.filter((o) => !o.id.startsWith("40000000")).length}`,
        status: draft ? "draft" : "awaiting_driver",
        kitchen_status: "preparing",
        created_at: new Date().toISOString(),
        driver_id: null,
        accepted_earnings: null,
        completed_at: null,
        cash_collected: null,
        details,
      };
      this.orders.unshift(order);
      this.log(order, user, draft ? "Saved a draft" : "Published a new order");
      return order.id;
    }
    const order = this.orders.find((o) => o.id === cmd.order_id);
    if (!order) throw new Error("Order not found.");
    const manager = this.canManage(user, order.branch_id);
    if (cmd.action === "accept") {
      if (!driver || driver.approval !== "approved" || !driver.online)
        throw new Error(
          "Go online with an approved driver account to accept offers.",
        );
      if (order.driver_id === user.id && !terminal(order.status))
        return order.id;
      if (driver.busy)
        throw new Error(
          "Complete your current delivery before accepting another.",
        );
      if (
        order.status !== "awaiting_driver" ||
        !driver.branch_ids.includes(order.branch_id)
      )
        throw new Error(
          "This delivery has already been taken or is unavailable.",
        );
      order.status = "assigned";
      order.driver_id = user.id;
      order.accepted_earnings = order.test_order
        ? 0
        : Math.round(order.delivery_fee * 0.8);
      order.arrival_confirmed_at = null;
      order.picked_up_at = null;
      driver.busy = true;
      this.log(order, user, "Accepted the delivery");
      return order.id;
    }
    if (cmd.action === "decline") {
      if (
        !driver ||
        driver.approval !== "approved" ||
        order.status !== "awaiting_driver"
      )
        throw new Error("Offer unavailable.");
      this.declined.add(`${user.id}:${order.id}`);
      return;
    }
    if (cmd.action === "kitchen") {
      if (!manager || terminal(order.status))
        throw new Error("You cannot update this kitchen order.");
      if (
        order.customer_order &&
        order.status === "draft" &&
        !order.customer_confirmed_at
      )
        throw new Error("Accept this online order before preparing the food.");
      order.kitchen_status = "ready";
      this.log(order, user, "Marked the kitchen ready");
      return;
    }
    if (cmd.action === "broadcast") {
      if (!manager || !["draft", "awaiting_driver"].includes(order.status))
        throw new Error("This order cannot be published.");
      if (order.customer_order && !order.customer_confirmed_at)
        throw new Error(
          "Accept this online order before publishing it to drivers.",
        );
      order.status = "awaiting_driver";
      for (const key of this.declined)
        if (key.endsWith(`:${order.id}`)) this.declined.delete(key);
      this.log(order, user, "Published the offer to available drivers");
      return;
    }
    if (cmd.action === "review_customer") {
      if (!manager || !order.customer_order || typeof cmd.accept !== "boolean")
        throw new Error(
          "Only the assigned branch manager or admin can review this online order.",
        );
      const message = (cmd.message || "").trim();
      if (
        !cmd.accept &&
        order.status === "cancelled" &&
        message &&
        order.details?.restaurant_message === message
      )
        return;
      if (order.status !== "draft")
        throw new Error(
          "This online order has already been reviewed or published.",
        );
      if (cmd.accept) {
        if (order.customer_confirmed_at) return;
        order.customer_confirmed_at = new Date().toISOString();
        this.log(order, user, "Accepted online order");
      } else {
        if (!message || message.length > 500)
          throw new Error(
            "Write a rejection message for the customer (up to 500 characters).",
          );
        order.details!.restaurant_message = message;
        order.status = "cancelled";
        this.log(order, user, "Rejected online order", message);
      }
      return;
    }
    if (cmd.action === "confirm_arrival") {
      if (!manager)
        throw new Error("Only this branch’s manager can confirm arrival.");
      if (order.arrival_confirmed_at) return;
      if (order.status !== "arrived" || !order.driver_id)
        throw new Error("The driver must report arrival first.");
      order.arrival_confirmed_at = new Date().toISOString();
      this.log(order, user, "Confirmed driver arrival");
      return;
    }
    if (cmd.action === "pickup") {
      if (
        !driver ||
        driver.approval !== "approved" ||
        order.driver_id !== user.id
      )
        throw new Error(
          "Only the assigned driver can confirm food collection.",
        );
      if (order.picked_up_at) return;
      if (
        order.status !== "arrived" ||
        !order.arrival_confirmed_at ||
        order.kitchen_status !== "ready"
      )
        throw new Error(
          "Arrival must be confirmed and the kitchen must be ready before collecting food.",
        );
      order.picked_up_at = new Date().toISOString();
      this.log(order, user, "Collected the food");
      return;
    }
    if (cmd.action === "status") {
      if (
        !manager &&
        (!driver ||
          driver.approval !== "approved" ||
          order.driver_id !== user.id)
      )
        throw new Error("You cannot update this delivery.");
      if (order.status === cmd.status) return;
      if (terminal(order.status))
        throw new Error("This order is already closed.");
      const allowed =
        (cmd.status === "arrived" &&
          order.status === "assigned" &&
          order.driver_id === user.id) ||
        (cmd.status === "out_for_delivery" &&
          order.status === "arrived" &&
          !!order.arrival_confirmed_at &&
          !!order.picked_up_at &&
          order.kitchen_status === "ready") ||
        (cmd.status === "delivered" && order.status === "out_for_delivery") ||
        (cmd.status === "awaiting_driver" &&
          ["assigned", "arrived"].includes(order.status) &&
          !order.picked_up_at) ||
        (cmd.status === "cancelled" &&
          manager &&
          ["draft", "awaiting_driver", "assigned", "arrived"].includes(
            order.status,
          ) &&
          !order.picked_up_at);
      if (!allowed)
        throw new Error(
          "This status change is not allowed. Confirm arrival, kitchen readiness and food collection before starting delivery.",
        );
      if (
        (manager || ["cancelled", "awaiting_driver"].includes(cmd.status)) &&
        !cmd.reason?.trim()
      )
        throw new Error("Add a reason for this status change.");
      if (
        cmd.status === "delivered" &&
        order.payment === "cash" &&
        cmd.cash_collected !== order.food_total + order.delivery_fee
      )
        throw new Error("Confirm the full cash amount collected.");
      const assigned = this.drivers.find((d) => d.id === order.driver_id);
      if (cmd.status === "arrived" || cmd.status === "delivered") {
        if (user.role !== "driver" || order.driver_id !== user.id)
          throw new Error(
            "Only the assigned driver can submit a checkpoint photo.",
          );
        if (typeof cmd.photo !== "string" || cmd.photo.length > 174764)
          throw new Error("Take a new checkpoint photo and try again.");
        const bytes = Buffer.from(cmd.photo, "base64");
        if (
          bytes.length < 100 ||
          bytes.length > 131072 ||
          !bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
          !bytes.subarray(-2).equals(Buffer.from([255, 217])) ||
          !bytes.includes(Buffer.from([255, 218]))
        )
          throw new Error("Choose a valid JPEG checkpoint photo.");
        const photos = this.checkpointPhotos.get(order.id) ?? [];
        photos.push({
          stage: cmd.status,
          submitted_at: new Date().toISOString(),
          driver: user.name,
          photo: cmd.photo,
        });
        this.checkpointPhotos.set(order.id, photos);
      }
      if (cmd.status === "delivered") {
        order.completed_at = new Date().toISOString();
        order.cash_collected =
          order.payment === "cash" ? cmd.cash_collected! : 0;
        if (
          !order.test_order &&
          !this.earnings.some((e) => e.order_id === order.id)
        )
          this.earnings.push({
            id: randomUUID(),
            order_id: order.id,
            driver_id: order.driver_id!,
            amount: order.accepted_earnings!,
            created_at: order.completed_at,
          });
      }
      if (terminal(cmd.status) || cmd.status === "awaiting_driver") {
        if (assigned) assigned.busy = false;
      }
      if (
        order.customer_order &&
        order.status === "draft" &&
        cmd.status === "cancelled"
      )
        order.details!.restaurant_message = cmd.reason!.trim();
      if (cmd.status === "awaiting_driver") {
        order.driver_id = null;
        order.accepted_earnings = null;
        order.arrival_confirmed_at = null;
        order.picked_up_at = null;
      }
      order.status = cmd.status;
      this.log(
        order,
        user,
        `Changed delivery to ${cmd.status.replaceAll("_", " ")}`,
        cmd.reason,
      );
      return;
    }
    throw new Error("Unknown action.");
  }
}

const root = globalThis as unknown as { rusticDemo?: DemoStore };
// Workers prohibit random ID generation while a module is being imported.
// Initialize the fictional data only when a demo request actually needs it.
export function getDemoStore() {
  return (root.rusticDemo ??= new DemoStore());
}
