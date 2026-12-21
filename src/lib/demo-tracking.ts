import { randomUUID } from "node:crypto";
import { getDemoStore, type DemoStore } from "./demo";
import {
  activeDelivery,
  validTrackingFix,
  type DriverLocation,
  type TrackingCommand,
} from "./tracking";
import type { User } from "./types";

export class DemoTrackingStore {
  locations = new Map<string, DriverLocation & { session_id: string }>();
  constructor(private providedStore?: DemoStore) {}
  private get store() {
    return this.providedStore ?? getDemoStore();
  }
  read(user: User, id: string): DriverLocation | null {
    this.store.assertUser(user);
    const order = this.store.orders.find((o) => o.id === id),
      location = this.locations.get(id);
    const driver = this.store.drivers.find((d) => d.id === order?.driver_id);
    const profile = this.store.users.find((u) => u.id === order?.driver_id);
    if (
      !order ||
      !activeDelivery(order) ||
      driver?.approval !== "approved" ||
      !profile?.active ||
      location?.driver_id !== order.driver_id
    ) {
      this.locations.delete(id);
      return null;
    }
    if (!(
      this.store.canManage(user, order.branch_id) ||
      (user.role === "driver" && user.id === order.driver_id)
    ))
      return null;
    if (!location || Date.parse(location.received_at) < Date.now() - 300000)
      return null;
    const { session_id: _session, ...point } = location;
    return structuredClone(point);
  }
  command(user: User, input: TrackingCommand) {
    this.store.assertUser(user);
    const order = this.store.orders.find((o) => o.id === input.order_id);
    const driver = this.store.drivers.find((d) => d.id === user.id);
    const previous = this.locations.get(input.order_id);
    if (input.action === "stop") {
      if (
        previous?.driver_id === user.id &&
        previous.session_id === input.session_id
      )
        this.locations.delete(input.order_id);
      return null;
    }
    if (
      user.role !== "driver" ||
      driver?.approval !== "approved" ||
      !order ||
      order.driver_id !== user.id ||
      !activeDelivery(order)
    )
      throw new Error(
        "Location sharing requires your active assigned delivery.",
      );
    if (input.action === "start") {
      const session_id = randomUUID();
      this.locations.set(order.id, {
        order_id: order.id,
        driver_id: user.id,
        session_id,
        latitude: null,
        longitude: null,
        accuracy: null,
        captured_at: null,
        received_at: new Date().toISOString(),
      });
      return session_id;
    }
    if (!validTrackingFix(input.fix))
      throw new Error("A recent, valid GPS position is required.");
    if (!previous || previous.session_id !== input.session_id) return false;
    if (
      previous.captured_at &&
      (Date.parse(input.fix.captured_at) <= Date.parse(previous.captured_at) ||
        Date.now() - Date.parse(previous.received_at) < 5000)
    )
      return false;
    this.locations.set(order.id, {
      ...previous,
      ...input.fix,
      received_at: new Date().toISOString(),
    });
    return true;
  }
}
const globalTracking = globalThis as unknown as {
  rusticDemoTracking?: DemoTrackingStore;
};
export const demoTracking = (globalTracking.rusticDemoTracking ??=
  new DemoTrackingStore());
