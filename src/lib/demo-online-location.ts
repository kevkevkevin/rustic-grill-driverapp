import { randomUUID } from "node:crypto";
import { getDemoStore, type DemoStore } from "./demo";
import { validTrackingFix, trackingFreshness } from "./tracking";
import type { OnlineLocation, OnlineLocationCommand } from "./online-location";
import type { User } from "./types";

export class DemoOnlineLocations {
  private locations = new Map<
    string,
    OnlineLocation & { session_id: string }
  >();
  constructor(private providedStore?: DemoStore) {}
  private get store() {
    return this.providedStore ?? getDemoStore();
  }
  read(user: User) {
    this.store.assertUser(user);
    return [...this.locations.values()].flatMap(
      ({ session_id: _session, ...location }) => {
        const driver = this.store.drivers.find(
          (d) => d.id === location.driver_id,
        );
        const profile = this.store.users.find(
          (u) => u.id === location.driver_id,
        );
        if (
          !driver?.online ||
          driver.approval !== "approved" ||
          !profile?.active ||
          profile.role !== "driver"
        ) {
          this.locations.delete(location.driver_id);
          return [];
        }
        if (
          trackingFreshness(location) === "expired" ||
          !(
            user.id === driver.id ||
            driver.branch_ids.some((b) => this.store.canManage(user, b))
          )
        )
          return [];
        return [structuredClone(location)];
      },
    );
  }
  command(user: User, input: OnlineLocationCommand) {
    this.store.assertUser(user);
    const driver = this.store.drivers.find((d) => d.id === user.id);
    const previous = this.locations.get(user.id);
    if (input.action === "stop") {
      if (previous?.session_id === input.session_id) {
        this.locations.delete(user.id);
        if (driver) driver.online = false;
      }
      return null;
    }
    if (user.role !== "driver" || driver?.approval !== "approved")
      throw new Error("An approved driver account is required.");
    if (!validTrackingFix(input.fix))
      throw new Error("A recent, valid GPS position is required.");
    if (input.action === "start") {
      const session_id = randomUUID();
      driver.online = true;
      this.locations.set(user.id, {
        driver_id: user.id,
        session_id,
        ...input.fix,
        received_at: new Date().toISOString(),
      });
      return session_id;
    }
    if (
      !driver.online ||
      !previous ||
      previous.session_id !== input.session_id ||
      Date.parse(input.fix.captured_at) <= Date.parse(previous.captured_at!) ||
      Date.now() - Date.parse(previous.received_at) < 5000
    )
      return false;
    this.locations.set(user.id, {
      ...previous,
      ...input.fix,
      received_at: new Date().toISOString(),
    });
    return true;
  }
}
const root = globalThis as unknown as {
  rusticDemoOnlineLocations?: DemoOnlineLocations;
};
export const demoOnlineLocations = (root.rusticDemoOnlineLocations ??=
  new DemoOnlineLocations());
