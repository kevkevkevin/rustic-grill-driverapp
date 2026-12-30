import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchVerifiedPayment,
  paymentConfig,
  validWebhookToken,
  verifyProviderPayment,
} from "../src/lib/payments";
import { pushPayload } from "../src/lib/push";

const checkout = "51000000-0000-4000-8000-000000000001";
const id = "52000000-0000-4000-8000-000000000001";
const fixture = () => ({
  id,
  currency: "SAR",
  amount: 5500,
  status: "paid",
  created_at: new Date().toISOString(),
  metadata: { rustic_checkout: checkout, rustic_mode: "test" },
});
test("payment verification rejects redirects, live charges, wrong currency, checkout, identifiers and malformed provider values", () => {
  assert.equal(verifyProviderPayment(fixture(), id, checkout).status, "paid");
  assert.equal(
    verifyProviderPayment({ ...fixture(), live: false }, id, checkout).status,
    "paid",
  );
  for (const change of [
    { live: true },
    { live: undefined },
    { live: null },
    { live: "false" },
    { currency: "USD" },
    { amount: 99 },
    { amount: 5500.5 },
    { amount: 99999999 },
    { status: "voided" },
    { created_at: "not-a-date" },
    { metadata: { rustic_checkout: checkout, rustic_mode: "live" } },
    { id: "wrong" },
  ])
    assert.throws(() =>
      verifyProviderPayment({ ...fixture(), ...change }, id, checkout),
    );
  assert.throws(() =>
    verifyProviderPayment(
      fixture(),
      id,
      "51000000-0000-4000-8000-000000000002",
    ),
  );
  assert.equal(
    verifyProviderPayment({ ...fixture(), status: "authorized" }, id, checkout)
      .status,
    "pending",
  );
  assert.equal(
    verifyProviderPayment({ ...fixture(), status: "failed" }, id, checkout)
      .status,
    "failed",
  );
});
test("sandbox configuration refuses live credentials; webhook authentication and provider fetch keep secrets server-side", async () => {
  const saved = { ...process.env };
  const originalFetch = globalThis.fetch;
  try {
    Object.assign(process.env, {
      MOYASAR_MODE: "test",
      MOYASAR_PUBLISHABLE_KEY: "pk_test_fixture",
      MOYASAR_SECRET_KEY: "sk_test_fixture",
      SUPABASE_SERVICE_ROLE_KEY: "private-test-fixture",
      MOYASAR_WEBHOOK_SECRET: "x".repeat(48),
    });
    assert.equal(paymentConfig().enabled, true);
    assert.equal(validWebhookToken("x".repeat(48)), true);
    assert.equal(validWebhookToken("y".repeat(48)), false);
    assert.equal(validWebhookToken("x"), false);
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.equal(String(url), `https://api.moyasar.com/v1/payments/${id}`);
      assert.equal(
        new Headers(options?.headers).get("Authorization"),
        `Basic ${Buffer.from("sk_test_fixture:").toString("base64")}`,
      );
      assert.equal(options?.body, undefined);
      return Response.json(fixture());
    };
    await assert.rejects(
      fetchVerifiedPayment("https://attacker.invalid/payment"),
    );
    assert.equal(calls, 0);
    assert.equal((await fetchVerifiedPayment(id, checkout)).amount, 5500);
    process.env.MOYASAR_SECRET_KEY = "sk_live_fixture";
    assert.equal(paymentConfig().enabled, false);
    await assert.rejects(fetchVerifiedPayment(id, checkout), /not configured/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env))
      if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
test("test-order notifications are clearly labeled and do not contain customer information", () => {
  const payload = pushPayload("offer", checkout, null, true);
  assert.equal(payload.title, "Rustic Grill · TEST ORDER");
  assert.equal(payload.order_id, checkout);
  assert.equal("phone" in payload, false);
});
