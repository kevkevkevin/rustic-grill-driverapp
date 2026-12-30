import test from "node:test";
import assert from "node:assert/strict";
import { prepareDriverOnline } from "../src/lib/driver-readiness";

test("going online requires notifications before requesting location", async () => {
  const events: string[] = [];
  let permitNotifications!: (allowed: boolean) => void;
  const permission = new Promise<boolean>((resolve) => {
    permitNotifications = resolve;
  });
  const started = prepareDriverOnline({
    notificationsEnabled: false,
    enableNotifications: () => {
      events.push("notifications");
      return permission;
    },
    startLocation: async () => {
      events.push("location-and-online");
      return true;
    },
  });
  assert.deepEqual(events, ["notifications"]);
  permitNotifications(false);
  assert.equal(await started, false);
  assert.deepEqual(
    events,
    ["notifications"],
    "blocked or dismissed alerts never start an online session",
  );
  assert.equal(
    await prepareDriverOnline({
      notificationsEnabled: false,
      enableNotifications: async () => {
        events.push("alerts-ready");
        return true;
      },
      startLocation: async () => {
        events.push("location-and-online");
        return true;
      },
    }),
    true,
  );
  assert.deepEqual(events, [
    "notifications",
    "alerts-ready",
    "location-and-online",
  ]);
});

test("existing notifications still require fresh GPS and a failed GPS check leaves the driver offline", async () => {
  let checks = 0;
  const input = {
    notificationsEnabled: true,
    enableNotifications: async () => {
      assert.fail("Do not repeat the browser alert prompt");
    },
    startLocation: async () => {
      checks++;
      return false;
    },
  };
  assert.equal(await prepareDriverOnline(input), false);
  assert.equal(checks, 1);
  assert.equal(
    await prepareDriverOnline({
      ...input,
      startLocation: async () => {
        checks++;
        return true;
      },
    }),
    true,
  );
  assert.equal(checks, 2);
});
