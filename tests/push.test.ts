import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
  pushPayload,
  safePushEndpoint,
  validPushSubscription,
} from "../src/lib/push";

test("push endpoints reject private URLs, credentials, ports and lookalike vendor domains", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/example",
    "https://web.push.apple.com/example",
    "https://updates.push.services.mozilla.com/wpush/v2/example",
    "https://wns2.notify.windows.com/w/?token=example",
  ])
    assert.equal(safePushEndpoint(url), true);
  for (const url of [
    "https://127.0.0.1/x",
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pass@fcm.googleapis.com/x",
    "https://web.push.apple.com.evil.example/x",
    "https://fcm.googleapis.com/x#token",
  ])
    assert.equal(safePushEndpoint(url), false);
  assert.equal(
    validPushSubscription({
      endpoint: "https://fcm.googleapis.com/x",
      keys: { p256dh: "B" + "a".repeat(86), auth: "b".repeat(22) },
    }),
    true,
  );
  assert.equal(
    validPushSubscription({
      endpoint: "https://fcm.googleapis.com/x",
      keys: { p256dh: "bad", auth: "bad" },
    }),
    false,
  );
});
test("notification payloads include no customer fields and only valid internal order IDs", () => {
  const payload = pushPayload("offer", "40000000-0000-4000-8000-000000000001");
  assert.match(payload.body, /new delivery/);
  assert.deepEqual(Object.keys(payload).sort(), [
    "body",
    "order_id",
    "tag",
    "title",
  ]);
  assert.equal(pushPayload("staff", "https://evil.example").order_id, null);
});
test("service worker shows a visible alert, never caches pages, and focuses the app without interrupting GPS with a reload", async () => {
  const handlers: Record<string, (event: any) => void> = {},
    shown: any[] = [],
    messages: any[] = [];
  let focused = 0,
    opened: string | undefined;
  const context = {
    URL,
    self: {
      location: { origin: "https://rustic.example" },
      skipWaiting() {},
      addEventListener: (type: string, fn: (e: any) => void) => {
        handlers[type] = fn;
      },
      registration: {
        showNotification: async (title: string, options: any) =>
          shown.push({ title, ...options }),
      },
      clients: {
        claim: async () => {},
        matchAll: async () => [
          {
            url: "https://rustic.example/staff",
            postMessage: (data: any) => {
              messages.push(data);
            },
            focus: async () => {
              focused++;
            },
          },
        ],
        openWindow: async (path: string) => {
          opened = path;
        },
      },
    },
  };
  vm.runInNewContext(await readFile("public/sw.js", "utf8"), context);
  assert.equal("fetch" in handlers, false);
  let work: Promise<unknown> = Promise.resolve();
  handlers.push({
    data: {
      json: () => pushPayload("ready", "40000000-0000-4000-8000-000000000001"),
    },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "Rustic Grill");
  assert.match(shown[0].body, /ready for pickup/);
  handlers.push({
    data: {
      json: () =>
        pushPayload(
          "offer",
          "40000000-0000-4000-8000-000000000001",
          null,
          true,
        ),
    },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(shown[1].title, "Rustic Grill · TEST ORDER");
  handlers.notificationclick({
    notification: {
      data: { order_id: "40000000-0000-4000-8000-000000000001" },
      close() {},
    },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(focused, 1);
  assert.equal(opened, undefined);
  assert.equal(messages[0].type, "rustic-notification-click");
  context.self.clients.matchAll = async () => [];
  handlers.notificationclick({
    notification: { data: { order_id: "https://evil.example" }, close() {} },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(opened, "/staff");
  handlers.notificationclick({
    notification: {
      data: {
        order_id: "40000000-0000-4000-8000-000000000001",
        audience: "customer",
      },
      close() {},
    },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(opened, "/?order=40000000-0000-4000-8000-000000000001");
  assert.equal(
    pushPayload("customer_ready", "40000000-0000-4000-8000-000000000001")
      .audience,
    "customer",
  );
  context.self.clients.matchAll = async () => [
    {
      url: "https://rustic.example/driver",
      postMessage() {
        assert.fail("customer alert must not target driver workspace");
      },
      focus: async () => {
        assert.fail("customer alert must not focus driver workspace");
      },
    },
    {
      url: "https://rustic.example/",
      postMessage(data: any) {
        messages.push(data);
      },
      focus: async () => {
        focused++;
      },
    },
  ];
  handlers.notificationclick({
    notification: {
      data: {
        order_id: "40000000-0000-4000-8000-000000000001",
        audience: "customer",
      },
      close() {},
    },
    waitUntil: (p: Promise<unknown>) => {
      work = p;
    },
  });
  await work;
  assert.equal(messages.at(-1).audience, "customer");
});
