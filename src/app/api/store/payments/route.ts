import { NextRequest, NextResponse, after } from "next/server";
import { customerContext } from "@/lib/customer-context";
import {
  paymentConfig,
  paymentServiceClient,
  fetchVerifiedPayment,
  recordVerifiedPayment,
} from "@/lib/payments";
import { quoteCart } from "@/lib/store-validation";
import { orderIdValid } from "@/lib/push";
import { dispatchPushJobs, pushConfigured } from "@/lib/push-server";
import type {
  Catalog,
  CustomerSnapshot,
  CartLine,
  City,
} from "@/lib/store-types";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: unknown) => {
  const message = error instanceof Error ? error.message : "Please try again.";
  return reply({ error: message }, message.includes("Sign in") ? 401 : 400);
};
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("config") === "1")
    return reply({ enabled: paymentConfig().enabled, mode: "test" });
  try {
    const { db } = await customerContext(req);
    if (!db)
      throw new Error(
        "Payment tests require a connected Rustic customer account.",
      );
    const target = req.nextUrl.searchParams.get("checkout");
    if (!orderIdValid(target)) throw new Error("Choose a valid checkout.");
    const result = await db.rpc("customer_online_checkout", {
      target_checkout: target,
    });
    if (result.error) throw new Error(result.error.message);
    return reply({
      checkout: result.data,
      publishable_key: paymentConfig().enabled
        ? paymentConfig().publishable
        : null,
    });
  } catch (error) {
    return fail(error);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return reply({ error: "Cross-site requests are not allowed." }, 403);
    if (Number(req.headers.get("content-length") || 0) > 60000)
      throw new Error("Checkout is too large.");
    const { db, id } = await customerContext(req);
    if (!db)
      throw new Error(
        "Payment tests require a connected Rustic customer account.",
      );
    const body = await req.json();
    if (JSON.stringify(body).length > 60000)
      throw new Error("Checkout is too large.");
    if (body.action === "verify") {
      if (!orderIdValid(body.checkout) || !orderIdValid(body.payment_id))
        throw new Error("Choose a valid payment.");
      const own = await db.rpc("customer_online_checkout", {
        target_checkout: body.checkout,
      });
      if (own.error || !own.data)
        throw new Error("Checkout not found for your account.");
      const payment = await fetchVerifiedPayment(
        body.payment_id,
        body.checkout,
      );
      if (payment.amount !== own.data.food_total + own.data.delivery_fee)
        throw new Error(
          "This test payment does not match the checkout amount.",
        );
      const order = await recordVerifiedPayment(payment);
      if (order && pushConfigured()) after(() => dispatchPushJobs(db, true));
      return reply({ status: payment.status, order_id: order });
    }
    if (
      body.action !== "create" ||
      !body.input ||
      !orderIdValid(body.input.checkout_key)
    )
      throw new Error("Choose a valid checkout.");
    const service = paymentServiceClient();
    const input = body.input;
    if (
      !["makkah", "madinah"].includes(input.city) ||
      !orderIdValid(input.address_id) ||
      typeof input.notes !== "string" ||
      input.notes.length > 1000
    )
      throw new Error("Check your delivery details.");
    const [menu, customer] = await Promise.all([
      db.rpc("shop_catalog"),
      db.rpc("customer_snapshot"),
    ]);
    if (menu.error || customer.error)
      throw new Error("Please refresh your cart and sign in again.");
    const catalog = menu.data as Catalog;
    const snapshot = customer.data as CustomerSnapshot;
    if (!snapshot.profile)
      throw new Error("Complete your customer profile first.");
    if (
      !snapshot.addresses.some(
        (a) => a.id === input.address_id && a.city === input.city,
      )
    )
      throw new Error("Choose a saved address in this city.");
    const shop = catalog.shops.find((s) => s.city === input.city);
    if (!shop?.accepting_orders || shop.delivery_fee === null)
      throw new Error("Online ordering is not open for this city yet.");
    const quote = quoteCart(
      catalog,
      input.city as City,
      input.lines as CartLine[],
    );
    if (
      quote.total !== input.expected_total ||
      shop.delivery_fee !== input.expected_delivery_fee
    )
      throw new Error("Prices changed. Review your updated cart.");
    const result = await service.rpc("prepare_test_checkout", {
      target_customer: id,
      input: {
        checkout_key: input.checkout_key,
        city: input.city,
        address_id: input.address_id,
        notes: input.notes,
        items: quote.items,
        food_total: quote.total,
        delivery_fee: shop.delivery_fee,
      },
    });
    if (result.error) throw new Error(result.error.message);
    return reply({ checkout_id: result.data });
  } catch (error) {
    return fail(error);
  }
}
