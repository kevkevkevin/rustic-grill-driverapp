import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { orderIdValid } from "./push";

export function paymentConfig() {
  const publishable = process.env.MOYASAR_PUBLISHABLE_KEY || "";
  const secret = process.env.MOYASAR_SECRET_KEY || "";
  const database = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const webhook = process.env.MOYASAR_WEBHOOK_SECRET || "";
  // This release deliberately cannot accept live keys or charge real money.
  const enabled =
    process.env.MOYASAR_MODE === "test" &&
    /^pk_test_[A-Za-z0-9_]+$/.test(publishable) &&
    /^sk_test_[A-Za-z0-9_]+$/.test(secret) &&
    !!database &&
    webhook.length >= 32;
  return { enabled, publishable, secret, webhook };
}

export function paymentServiceClient() {
  if (!paymentConfig().enabled || !process.env.NEXT_PUBLIC_SUPABASE_URL)
    throw new Error(
      "Test card payments are not configured yet. Choose cash on delivery.",
    );
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

export function validWebhookToken(value: unknown) {
  const expected = paymentConfig().webhook;
  if (typeof value !== "string" || expected.length < 32 || value.length > 256)
    return false;
  const supplied = Buffer.from(value);
  const correct = Buffer.from(expected);
  return (
    supplied.length === correct.length && timingSafeEqual(supplied, correct)
  );
}

export type VerifiedPayment = {
  id: string;
  checkout: string;
  status: "pending" | "paid" | "failed" | "refunded";
  amount: number;
  created_at: string;
};

export function verifyProviderPayment(
  value: unknown,
  paymentId: string,
  checkout?: string,
): VerifiedPayment {
  const p = value as Record<string, unknown> | null;
  const metadata = p?.metadata as Record<string, unknown> | undefined;
  const created = Date.parse(String(p?.created_at || ""));
  if (
    !p ||
    p.id !== paymentId ||
    !orderIdValid(p.id) ||
    // Moyasar's payment response omits `live`; sandbox isolation comes from
    // the sk_test_ server credential used by fetchVerifiedPayment. Reject an
    // explicit live flag if a provider response includes one.
    ("live" in p && p.live !== false) ||
    p.currency !== "SAR" ||
    !Number.isInteger(p.amount) ||
    Number(p.amount) < 100 ||
    Number(p.amount) > 10100000 ||
    !orderIdValid(metadata?.rustic_checkout) ||
    metadata?.rustic_mode !== "test" ||
    (checkout && metadata.rustic_checkout !== checkout) ||
    !Number.isFinite(created) ||
    created > Date.now() + 300000
  )
    throw new Error("This test payment does not match the Rustic checkout.");
  const status =
    p.status === "paid" || p.status === "failed" || p.status === "refunded"
      ? p.status
      : ["initiated", "authorized", "verified"].includes(String(p.status))
        ? "pending"
        : null;
  if (!status)
    throw new Error(
      "This payment cannot be confirmed. Please contact your branch.",
    );
  return {
    id: p.id,
    checkout: metadata.rustic_checkout,
    status,
    amount: Number(p.amount),
    created_at: String(p.created_at),
  };
}

export async function fetchVerifiedPayment(
  paymentId: string,
  checkout?: string,
) {
  if (!orderIdValid(paymentId)) throw new Error("Choose a valid payment.");
  const config = paymentConfig();
  if (!config.enabled)
    throw new Error(
      "Test card payments are not configured yet. Choose cash on delivery.",
    );
  const response = await fetch(
    `https://api.moyasar.com/v1/payments/${paymentId}`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(config.secret + ":").toString("base64")}`,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new Error(
      "We could not verify the test payment. Please try checking again.",
    );
  return verifyProviderPayment(await response.json(), paymentId, checkout);
}

export async function recordVerifiedPayment(payment: VerifiedPayment) {
  const db = paymentServiceClient();
  const result = await db.rpc("record_verified_test_payment", {
    target_checkout: payment.checkout,
    provider_payment: payment.id,
    paid_amount: payment.amount,
    outcome: payment.status,
    provider_created_at: payment.created_at,
  });
  if (result.error) throw new Error(result.error.message);
  return result.data as string | null;
}
