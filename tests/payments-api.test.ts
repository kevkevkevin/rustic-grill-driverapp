import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { initialCatalog } from "../src/lib/menu-catalog";
import { itemAvailable } from "../src/lib/store-types";

test("payment APIs price the cart on the server, enforce account ownership, authenticate webhooks, and ignore forged return statuses", async () => {
  const saved = { ...process.env },
    originalFetch = globalThis.fetch;
  const checkout = "51000000-0000-4000-8000-000000000001",
    paymentId = "52000000-0000-4000-8000-000000000001";
  const customer = "40000000-0000-4000-8000-000000000001",
    address = "41000000-0000-4000-8000-000000000001";
  const order = "53000000-0000-4000-8000-000000000001";
  const catalog = initialCatalog();
  catalog.shops.find((s) => s.city === "madinah")!.accepting_orders = true;
  catalog.shops.find((s) => s.city === "madinah")!.delivery_fee = 2000;
  const item = catalog.items.find(
    (i) =>
      itemAvailable(catalog, i, "madinah") &&
      i.price > 0 &&
      !i.config.side &&
      !i.config.opts &&
      !i.config.choose,
  )!;
  let live: boolean | undefined = undefined,
    amount = item.price + 2000,
    providerCalls = 0,
    prepared = 0,
    recorded = 0;
  const rpcBodies: Record<string, unknown>[] = [];
  try {
    Object.assign(process.env, {
      NEXT_PUBLIC_SUPABASE_URL: "https://unit.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-fixture",
      SUPABASE_SERVICE_ROLE_KEY: "private-test-fixture",
      MOYASAR_MODE: "test",
      MOYASAR_PUBLISHABLE_KEY: "pk_test_fixture",
      MOYASAR_SECRET_KEY: "sk_test_fixture",
      MOYASAR_WEBHOOK_SECRET: "w".repeat(48),
    });
    for (const key of [
      "VAPID_PRIVATE_KEY",
      "PUSH_DISPATCH_TOKEN",
      "PUSH_VAPID_SUBJECT",
    ])
      delete process.env[key];
    globalThis.fetch = async (input, options) => {
      const url = new URL(String(input));
      if (url.hostname === "api.moyasar.com") {
        providerCalls++;
        assert.equal(url.pathname, `/v1/payments/${paymentId}`);
        return Response.json({
          id: paymentId,
          live,
          amount,
          currency: "SAR",
          status: "paid",
          created_at: new Date().toISOString(),
          metadata: { rustic_checkout: checkout, rustic_mode: "test" },
        });
      }
      assert.equal(url.hostname, "unit.supabase.co");
      if (url.pathname === "/auth/v1/user")
        return Response.json({
          id: customer,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: {},
          user_metadata: {},
          created_at: new Date().toISOString(),
        });
      const body = options?.body ? JSON.parse(String(options.body)) : {};
      if (url.pathname.endsWith("/shop_catalog")) return Response.json(catalog);
      if (url.pathname.endsWith("/customer_snapshot"))
        return Response.json({
          profile: {
            id: customer,
            name: "Test Customer",
            phone: "+966500000000",
            city: "madinah",
            language: "en",
          },
          addresses: [{ id: address, city: "madinah" }],
          orders: [],
        });
      if (url.pathname.endsWith("/customer_online_checkout")) {
        if (body.target_checkout !== checkout)
          return Response.json(
            { message: "Checkout not found for your account." },
            { status: 400 },
          );
        return Response.json({
          id: checkout,
          food_total: item.price,
          delivery_fee: 2000,
          status: "pending",
        });
      }
      assert.equal(
        new Headers(options?.headers).get("Authorization"),
        "Bearer private-test-fixture",
      );
      if (url.pathname.endsWith("/prepare_test_checkout")) {
        prepared++;
        rpcBodies.push(body);
        return Response.json(checkout);
      }
      if (url.pathname.endsWith("/record_verified_test_payment")) {
        if (body.paid_amount !== item.price + 2000)
          return Response.json({ message: "Invalid amount" }, { status: 400 });
        recorded++;
        return Response.json(order);
      }
      throw new Error(`Unexpected fixture endpoint ${url.pathname}`);
    };
    const api = await import("../src/app/api/store/payments/route");
    const webhook =
      await import("../src/app/api/payments/moyasar/webhook/route");
    const post = (body: object, auth = true, site = "same-origin") =>
      api.POST(
        new NextRequest("https://rustic.example/api/store/payments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "sec-fetch-site": site,
            ...(auth ? { Authorization: "Bearer user-test-fixture" } : {}),
          },
          body: JSON.stringify(body),
        }),
      );
    const payload = {
      action: "create",
      input: {
        checkout_key: checkout,
        city: "madinah",
        address_id: address,
        notes: "TEST",
        lines: [{ key: "test", item_id: item.id, quantity: 1, extras: [] }],
        expected_total: item.price,
        expected_delivery_fee: 2000,
        items: [{ unit_price: 1 }],
        untrusted: "must not persist",
      },
    };
    assert.equal((await post(payload, false)).status, 401);
    assert.equal((await post(payload, true, "cross-site")).status, 403);
    assert.equal(
      (
        await post({
          ...payload,
          input: { ...payload.input, expected_total: 1 },
        })
      ).status,
      400,
    );
    assert.equal(prepared, 0);
    assert.equal((await post(payload)).status, 200);
    const canonical = rpcBodies[0].input as Record<string, unknown>;
    assert.equal(canonical.food_total, item.price);
    assert.equal("untrusted" in canonical, false);
    assert.equal(
      (canonical.items as { unit_price: number }[])[0].unit_price,
      item.price,
    );
    assert.equal(
      (
        await post({
          action: "verify",
          checkout: "51000000-0000-4000-8000-000000000002",
          payment_id: paymentId,
          status: "paid",
        })
      ).status,
      400,
    );
    assert.equal(providerCalls, 0);
    amount = 100;
    assert.equal(
      (await post({ action: "verify", checkout, payment_id: paymentId }))
        .status,
      400,
    );
    assert.equal(recorded, 0);
    amount = item.price + 2000;
    live = true;
    assert.equal(
      (await post({ action: "verify", checkout, payment_id: paymentId }))
        .status,
      400,
    );
    assert.equal(recorded, 0);
    live = undefined;
    const verificationLogs: unknown[][] = [];
    const originalInfo = console.info;
    console.info = (...args) => verificationLogs.push(args);
    try {
      const challenge = (secret_token: string, verification_code: unknown) =>
        webhook.POST(
          new NextRequest(
            "https://rustic.example/api/payments/moyasar/webhook",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                secret_token,
                type: "webhook_verification",
                data: { verification_code },
              }),
            },
          ),
        );
      assert.equal((await challenge("wrong", "123456")).status, 401);
      assert.equal(
        (await challenge("w".repeat(48), "123456\nforged log")).status,
        400,
      );
      assert.equal((await challenge("w".repeat(48), 123456)).status, 400);
      assert.deepEqual(verificationLogs, []);
      const verifiedWebhook = await challenge("w".repeat(48), "123456");
      assert.equal(verifiedWebhook.status, 200);
      assert.deepEqual(await verifiedWebhook.json(), { received: true });
      assert.deepEqual(verificationLogs, [
        ["[Moyasar] Webhook verification code: 123456"],
      ]);
      assert.equal(recorded, 0);
    } finally {
      console.info = originalInfo;
    }
    const notify = (token: string) =>
      webhook.POST(
        new NextRequest("https://rustic.example/api/payments/moyasar/webhook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            secret_token: token,
            type: "payment_paid",
            live: false,
            data: { id: paymentId },
          }),
        }),
      );
    assert.equal((await notify("wrong")).status, 401);
    assert.equal((await notify("w".repeat(48))).status, 200);
    assert.equal(recorded, 1);
    const verified = await post({
      action: "verify",
      checkout,
      payment_id: paymentId,
      status: "failed",
    });
    assert.equal(verified.status, 200);
    assert.equal((await verified.json()).order_id, order);
    const config = await api.GET(
      new NextRequest("https://rustic.example/api/store/payments?config=1"),
    );
    assert.deepEqual(await config.json(), { enabled: true, mode: "test" });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env))
      if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
