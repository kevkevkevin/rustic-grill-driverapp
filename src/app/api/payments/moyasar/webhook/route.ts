import { NextRequest, NextResponse, after } from "next/server";
import {
  fetchVerifiedPayment,
  recordVerifiedPayment,
  validWebhookToken,
  paymentServiceClient,
} from "@/lib/payments";
import { dispatchPushJobs, pushConfigured } from "@/lib/push-server";
import { orderIdValid } from "@/lib/push";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  try {
    if (Number(req.headers.get("content-length") || 0) > 30000)
      return new NextResponse(null, { status: 413 });
    const body = await req.json();
    if (JSON.stringify(body).length > 30000)
      return new NextResponse(null, { status: 413 });
    if (!validWebhookToken(body.secret_token))
      return new NextResponse(null, { status: 401 });
    if (body.type === "webhook_verification") {
      const code = body.data?.verification_code;
      if (typeof code !== "string" || !/^\d{6}$/.test(code))
        return new NextResponse(null, { status: 400 });
      // Moyasar requires this short-lived setup code in its dashboard. Keep it
      // in private server logs only; never log the request or its secret token.
      console.info(`[Moyasar] Webhook verification code: ${code}`);
      return NextResponse.json({ received: true });
    }
    if (
      ![
        "payment_paid",
        "payment_captured",
        "payment_failed",
        "payment_refunded",
      ].includes(body.type)
    )
      return NextResponse.json({ received: true });
    if (!orderIdValid(body.data?.id))
      return new NextResponse(null, { status: 400 });
    // The webhook is only a signal. Re-fetch the payment with our secret key;
    // never fulfill an order using the webhook body or a redirect status alone.
    const payment = await fetchVerifiedPayment(body.data.id);
    await recordVerifiedPayment(payment);
    if (pushConfigured())
      after(() => dispatchPushJobs(paymentServiceClient(), true));
    return NextResponse.json({ received: true });
  } catch {
    // A retryable response allows Moyasar to recover a transient provider/DB failure.
    return NextResponse.json(
      { error: "Payment verification is temporarily unavailable." },
      { status: 503 },
    );
  }
}
