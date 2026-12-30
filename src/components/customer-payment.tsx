"use client";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { CreditCard, LoaderCircle, ShieldCheck } from "lucide-react";
import { storeRequest } from "@/lib/store-client";
import { money } from "@/lib/types";
import type { City, OrderItem } from "@/lib/store-types";

type Checkout = {
  id: string;
  city: City;
  food_total: number;
  delivery_fee: number;
  status: "pending" | "paid" | "failed" | "refunded";
  payment_id: string | null;
  order_id: string | null;
  items: OrderItem[];
  expires_at: string;
  test: true;
};
type MoyasarForm = { init: (options: Record<string, unknown>) => unknown };

export function CustomerPayment({
  checkoutId,
  gatewayId,
  ar,
  onOrder,
  onRetry,
}: {
  checkoutId: string;
  gatewayId: string | null;
  ar: boolean;
  onOrder: (id: string) => void;
  onRetry: () => void;
}) {
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [publishable, setPublishable] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const onOrderRef = useRef(onOrder);
  onOrderRef.current = onOrder;
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  useEffect(() => {
    let disposed = false;
    const read = async (verify: boolean) => {
      try {
        if (verify && gatewayId)
          await storeRequest("/api/store/payments", {
            action: "verify",
            checkout: checkoutId,
            payment_id: gatewayId,
          });
        const data = await storeRequest<{
          checkout: Checkout;
          publishable_key: string | null;
        }>(`/api/store/payments?checkout=${checkoutId}`);
        if (disposed) return;
        setCheckout(data.checkout);
        setPublishable(data.publishable_key);
        setError("");
        if (data.checkout.order_id) onOrderRef.current(data.checkout.order_id);
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      }
    };
    void read(!!gatewayId);
    // Webhooks recover the checkout even when the browser's 3DS return is lost.
    const timer = setInterval(() => void read(false), 7000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [checkoutId, gatewayId]);
  const checkAgain = async () => {
    if (!gatewayId && !checkout?.payment_id) return;
    setChecking(true);
    setError("");
    try {
      const result = await storeRequest<{ order_id: string | null }>(
        "/api/store/payments",
        {
          action: "verify",
          checkout: checkoutId,
          payment_id: gatewayId || checkout?.payment_id,
        },
      );
      if (result.order_id) onOrderRef.current(result.order_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  };
  return (
    <div className="store-online-payment">
      <div className="store-payment-test" role="note">
        <ShieldCheck size={22} />
        <div>
          <strong>{tr("Moyasar test payment", "دفع تجريبي عبر ميسر")}</strong>
          <p>
            {tr(
              "Use a Moyasar test card only. No real money is charged. A successful payment creates a TEST order for your branch and driver.",
              "استخدم بطاقة ميسر التجريبية فقط. لن يتم خصم أموال حقيقية. عند النجاح، يُرسل طلب تجريبي للفرع والسائق.",
            )}
          </p>
        </div>
      </div>
      {error && (
        <p className="store-form-error" role="alert">
          {error}
        </p>
      )}
      {!checkout && !error && (
        <p className="store-payment-loading">
          <LoaderCircle className="spin" size={20} />
          {tr("Loading secure checkout…", "جارٍ تحميل صفحة الدفع…")}
        </p>
      )}
      {checkout && (
        <>
          <div className="store-totals">
            <div>
              <span>{tr("Test payment total", "إجمالي الدفع التجريبي")}</span>
              <b>
                SAR {money(checkout.food_total + checkout.delivery_fee, true)}
              </b>
            </div>
          </div>
          {checkout.status === "failed" ? (
            <>
              <p role="status">
                {tr(
                  "The test payment was declined. No order was created and your cart is saved.",
                  "تم رفض الدفع التجريبي. لم يتم إنشاء طلب، وسلتك محفوظة.",
                )}
              </p>
              <button className="store-primary store-full" onClick={onRetry}>
                {tr(
                  "Return to cart and try again",
                  "العودة للسلة والمحاولة مجدداً",
                )}
              </button>
            </>
          ) : Date.parse(checkout.expires_at) <= Date.now() &&
            !checkout.payment_id &&
            !gatewayId ? (
            <>
              <p>
                {tr(
                  "This checkout has expired. Start a new payment from your cart.",
                  "انتهت صلاحية الدفع. ابدأ عملية جديدة من السلة.",
                )}
              </p>
              <button className="store-primary" onClick={onRetry}>
                {tr("Back to cart", "العودة للسلة")}
              </button>
            </>
          ) : gatewayId || checkout.payment_id ? (
            <>
              <p role="status">
                {tr(
                  "Checking payment with Moyasar. Your order appears after payment is confirmed.",
                  "جارٍ التحقق من الدفع مع ميسر. سيظهر طلبك بعد التأكيد.",
                )}
              </p>
              <button
                className="store-primary store-full"
                onClick={() => void checkAgain()}
                disabled={checking}
              >
                {checking ? (
                  <LoaderCircle size={18} className="spin" />
                ) : (
                  <CreditCard size={18} />
                )}
                {tr("Check payment again", "التحقق من الدفع مجدداً")}
              </button>
              <p className="store-muted">
                {tr(
                  "Avoid paying again while confirmation is pending.",
                  "تجنب الدفع مجدداً أثناء انتظار التأكيد.",
                )}
              </p>
            </>
          ) : publishable ? (
            <MoyasarCardForm
              key={checkout.id}
              checkout={checkout}
              publishable={publishable}
              ar={ar}
              onError={setError}
            />
          ) : (
            <p>
              {tr(
                "Test card payments are temporarily unavailable. Your cart is saved.",
                "الدفع التجريبي غير متاح مؤقتاً. سلتك محفوظة.",
              )}
            </p>
          )}
          <a
            className="store-text-button"
            href="https://docs.moyasar.com/guides/card-payments/test-cards"
            target="_blank"
            rel="noreferrer"
          >
            {tr("Moyasar test card numbers ↗", "أرقام بطاقات ميسر التجريبية ↗")}
          </a>
        </>
      )}
    </div>
  );
}

function MoyasarCardForm({
  checkout,
  publishable,
  ar,
  onError,
}: {
  checkout: Checkout;
  publishable: string;
  ar: boolean;
  onError: (message: string) => void;
}) {
  const form = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const ready = () => {
    const moyasar = (window as unknown as { Moyasar?: MoyasarForm }).Moyasar;
    if (initialized.current || !form.current || !moyasar) return;
    initialized.current = true;
    try {
      moyasar.init({
        element: form.current,
        amount: checkout.food_total + checkout.delivery_fee,
        currency: "SAR",
        description: `Rustic Grill TEST checkout ${checkout.id}`,
        publishable_api_key: publishable,
        callback_url: `${window.location.origin}/?checkout=${checkout.id}`,
        methods: ["creditcard"],
        supported_networks: ["mada", "visa", "mastercard"],
        language: ar ? "ar" : "en",
        fixed_width: false,
        metadata: { rustic_checkout: checkout.id, rustic_mode: "test" },
        on_completed: async (payment: { id: string }) => {
          // Persist the provider ID before redirecting to 3DS. No card number,
          // CVC, token or complete provider response reaches our server.
          await storeRequest("/api/store/payments", {
            action: "verify",
            checkout: checkout.id,
            payment_id: payment.id,
          });
        },
        on_failure: async () =>
          onError(
            ar
              ? "تعذر الدفع. تحقق من البطاقة التجريبية وحاول مجدداً."
              : "Payment could not complete. Check your test card and try again.",
          ),
      });
    } catch {
      onError(
        ar
          ? "تعذر تحميل نموذج الدفع. أعد فتح الدفع للمحاولة مجدداً."
          : "The payment form could not load. Reopen checkout to try again.",
      );
    }
  };
  return (
    <>
      <link
        rel="stylesheet"
        href="https://cdn.jsdelivr.net/npm/moyasar-payment-form@2.3.4/dist/moyasar.css"
      />
      <div ref={form} className="mysr-form store-card-form" />
      <Script
        src="https://cdn.jsdelivr.net/npm/moyasar-payment-form@2.3.4/dist/moyasar.umd.min.js"
        onReady={ready}
        onError={() =>
          onError(
            ar
              ? "تعذر الاتصال بميسر. تحقق من اتصالك."
              : "Could not load Moyasar. Check your connection.",
          )
        }
      />
    </>
  );
}
