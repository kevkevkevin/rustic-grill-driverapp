"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
  type RefObject,
} from "react";
import {
  ShoppingBag,
  UserRound,
  MapPin,
  ChevronDown,
  X,
  Plus,
  Minus,
  Check,
  LoaderCircle,
  Navigation,
  LocateFixed,
  LogOut,
  LogIn,
  Package,
  Bell,
} from "lucide-react";
import { getBrowserClient, liveConfigured } from "@/lib/supabase";
import { storeRequest } from "@/lib/store-client";
import {
  cityName,
  cityBranch,
  itemImage,
  itemAvailable,
  type City,
  type Catalog,
  type MenuItem,
  type CartLine,
  type CustomerSnapshot,
  type CustomerAddress,
  type CustomerProfile,
  type CustomerOrder,
  type CustomerTracking,
} from "@/lib/store-types";
import { quoteCart } from "@/lib/store-validation";
import { money, riyadhDate } from "@/lib/types";
import { BRANCH_LOCATIONS, branchCoordinates } from "@/lib/locations";
import { DeliveryMap } from "./delivery-map";
import { CustomerCityPicker } from "./customer-city-picker";
import { CustomerPayment } from "./customer-payment";
import { orderIdValid } from "@/lib/push";
import {
  PhoneNotificationSettings,
  usePhoneNotifications,
  PhoneNotificationListener,
} from "./phone-notifications";
import { NotificationPrompt } from "./notification-prompt";
import { stopPhoneNotifications } from "@/lib/phone-notifications";
import {
  isMapPoint,
  type MapPoint,
  type AddressResult,
  type RoadRoute,
} from "@/lib/maps";
import {
  locationAge,
  trackingFreshness,
  type DriverLocation,
} from "@/lib/tracking";

type Panel =
  | "auth"
  | "profile"
  | "address"
  | "cart"
  | "orders"
  | "city"
  | "payment"
  | null;
const emptySnapshot: CustomerSnapshot = {
  profile: null,
  addresses: [],
  orders: [],
};
const text = (ar: boolean, en: string, arabic: string) => (ar ? arabic : en);
export function CustomerSite() {
  const [city, setCity] = useState<City | null>(null),
    [language, setLanguage] = useState<"en" | "ar">("en"),
    [catalog, setCatalog] = useState<Catalog | null>(null),
    [cart, setCart] = useState<CartLine[]>([]),
    [panel, setPanel] = useState<Panel>(null),
    [selected, setSelected] = useState<string | null>(null),
    [side, setSide] = useState<string | undefined>(),
    [authId, setAuthId] = useState<string | null>(null),
    [authReady, setAuthReady] = useState(false),
    [snapshot, setSnapshot] = useState<CustomerSnapshot>(emptySnapshot),
    [addressId, setAddressId] = useState(""),
    [guestAddress, setGuestAddress] = useState<Partial<CustomerAddress> | null>(
      null,
    ),
    [activeOrder, setActiveOrder] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [frameVersion, setFrameVersion] = useState(0),
    [loaded, setLoaded] = useState(false),
    [cartLoaded, setCartLoaded] = useState(false);
  const [customizing, setCustomizing] = useState<string | null>(null);
  const [activePayment, setActivePayment] = useState<string | null>(null);
  const [checkoutNotes, setCheckoutNotes] = useState("");
  const [checkoutPayment, setCheckoutPayment] = useState<"cash" | "card">(
    "cash",
  );
  const [notificationPrompt, setNotificationPrompt] = useState(false);
  const notificationShown = useRef<string | null>(null);
  const rememberedAddress = useRef("");
  const [gatewayPayment, setGatewayPayment] = useState<string | null>(null);
  const paymentReturn = useRef(false);
  const cardCheckoutKey = useRef<{ input: string; key: string } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null),
    checkoutKey = useRef(""),
    pendingCheckout = useRef(false);
  const pendingNotification = useRef(false);
  const catalogSignature = useRef("");
  const ar = language === "ar";
  const tr = (en: string, arabic: string) => text(ar, en, arabic);
  const loadCatalog = useCallback(async (next: City) => {
    const data = await storeRequest<{
      catalog: Catalog;
      menu: Record<string, unknown>;
    }>(`/api/store/menu?city=${next}`);
    const signature = JSON.stringify(data.catalog);
    if (catalogSignature.current && catalogSignature.current !== signature)
      frame.current?.contentWindow?.postMessage(
        { type: "rustic:catalog", menu: data.menu },
        window.location.origin,
      );
    catalogSignature.current = signature;
    setCatalog(data.catalog);
    setCustomizing((id) =>
      id && data.catalog.items.some((i) => i.id === id) ? id : null,
    );
    return data.catalog;
  }, []);
  const refreshCustomer = useCallback(async () => {
    const data = await storeRequest<CustomerSnapshot>("/api/store/customer");
    setSnapshot(data);
    return data;
  }, []);
  useEffect(() => {
    try {
      const savedCity = localStorage.getItem("rustic-customer-city");
      if (savedCity === "madinah" || savedCity === "makkah") setCity(savedCity);
      const savedLanguage = localStorage.getItem("rustic-customer-language");
      if (savedLanguage === "ar") setLanguage("ar");
      const savedCart = JSON.parse(
        localStorage.getItem("rustic-customer-cart") || "[]",
      );
      if (Array.isArray(savedCart)) setCart(savedCart);
      const savedAddress = JSON.parse(
        localStorage.getItem("rustic-customer-address") || "null",
      );
      if (savedAddress) setGuestAddress(savedAddress);
      const savedPayment = localStorage.getItem("rustic-pending-payment");
      if (orderIdValid(savedPayment)) setActivePayment(savedPayment);
    } catch {}
    setCartLoaded(true);
    setLoaded(true);
    const db = getBrowserClient();
    if (!db) {
      setAuthId("demo");
      setAuthReady(true);
      return;
    }
    let disposed = false;
    void db.auth.getSession().then(({ data }) => {
      if (disposed) return;
      const user = data.session?.user;
      setAuthId(user?.id || null);
      setAuthReady(true);
    });
    const { data: listener } = db.auth.onAuthStateChange((_event, session) => {
      if (!disposed) setAuthId(session?.user.id || null);
    });
    return () => {
      disposed = true;
      listener.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!authReady) return;
    const url = new URL(window.location.href);
    const checkout = url.searchParams.get("checkout");
    if (!orderIdValid(checkout)) return;
    const payment = url.searchParams.get("id");
    setActivePayment(checkout);
    setGatewayPayment(orderIdValid(payment) ? payment : null);
    paymentReturn.current = true;
    setPanel(authId ? "payment" : "auth");
    for (const name of ["checkout", "id", "status", "message"])
      url.searchParams.delete(name);
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [authReady, authId]);
  useEffect(() => {
    if (!loaded) return;
    void loadCatalog(city || "madinah").catch((e) => setError(e.message));
    const refresh = () => {
      if (document.visibilityState !== "hidden")
        void loadCatalog(city || "madinah").catch(() => {});
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [city, loaded, loadCatalog]);
  useEffect(() => {
    if (!cartLoaded) return;
    localStorage.setItem("rustic-customer-cart", JSON.stringify(cart));
    checkoutKey.current = "";
  }, [cart, cartLoaded]);
  useEffect(() => {
    if (!authId) {
      setSnapshot(emptySnapshot);
      return;
    }
    let disposed = false;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const data = await storeRequest<CustomerSnapshot>(
          "/api/store/customer",
        );
        if (!disposed) {
          setSnapshot(data);
          if (!data.profile && pendingCheckout.current) setPanel("profile");
        }
      } catch (e) {
        if (!disposed)
          setError(e instanceof Error ? e.message : "Please sign in again.");
      }
    };
    void load();
    const timer = setInterval(() => void load(), 7000);
    window.addEventListener("focus", load);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [authId]);
  const switchCity = (next: City, chooseAddress = true) => {
    setCity(next);
    setSelected(null);
    setAddressId("");
    checkoutKey.current = "";
    localStorage.setItem("rustic-customer-city", next);
    if (chooseAddress) setPanel("address");
  };
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== "rustic:menu"
      )
        return;
      const data = event.data;
      if (data.city === "madinah" || data.city === "makkah") {
        if (data.city !== city) {
          setCity(data.city);
          localStorage.setItem("rustic-customer-city", data.city);
          setAddressId("");
          if (!city) setPanel("address");
        }
      }
      if (data.language === "ar" || data.language === "en") {
        setLanguage(data.language);
        localStorage.setItem("rustic-customer-language", data.language);
      }
      setSelected(typeof data.item_id === "string" ? data.item_id : null);
      setSide(typeof data.side === "string" ? data.side : undefined);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [city]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const addresses = snapshot.addresses.filter((a) => a.city === city);
  const address = addresses.find((a) => a.id === addressId) || addresses[0];
  const picked = catalog?.items.find((i) => i.id === selected);
  const currentOrder = snapshot.orders.find((o) => o.id === activeOrder);
  const notifications = usePhoneNotifications({
    customer: true,
    ar,
    demo: !liveConfigured,
    active: !!authId && !!snapshot.profile,
    identityKey: authId || "",
  });
  useEffect(() => {
    notificationShown.current = null;
    setNotificationPrompt(false);
  }, [authId]);
  useEffect(() => {
    if (!authId || !city || !snapshot.profile) return;
    const key = `${authId}:${city}`;
    if (rememberedAddress.current === key) return;
    rememberedAddress.current = key;
    try {
      const saved = localStorage.getItem(`rustic-selected-address:${key}`);
      if (snapshot.addresses.some((a) => a.city === city && a.id === saved))
        setAddressId(saved!);
    } catch {}
  }, [authId, city, snapshot.profile, snapshot.addresses]);
  useEffect(() => {
    if (
      !authId ||
      !city ||
      !addressId ||
      !addresses.some((a) => a.id === addressId)
    )
      return;
    try {
      localStorage.setItem(
        `rustic-selected-address:${authId}:${city}`,
        addressId,
      );
    } catch {}
  }, [authId, city, addressId, snapshot.addresses]);
  useEffect(() => {
    if (
      panel !== "orders" ||
      !currentOrder ||
      !authId ||
      snapshot.profile?.id !== authId ||
      !notifications.loaded ||
      notifications.demo ||
      notifications.enabled ||
      notificationShown.current === authId
    )
      return;
    notificationShown.current = authId;
    try {
      if (
        Date.now() -
          Number(
            localStorage.getItem(`rustic-order-alert-prompt:${authId}`) || 0,
          ) <
        7 * 86400000
      )
        return;
    } catch {}
    setNotificationPrompt(true);
  }, [
    panel,
    currentOrder?.id,
    authId,
    notifications.loaded,
    notifications.enabled,
    notifications.demo,
  ]);
  const dismissNotificationPrompt = () => {
    setNotificationPrompt(false);
    try {
      localStorage.setItem(
        `rustic-order-alert-prompt:${authId}`,
        String(Date.now()),
      );
    } catch {}
  };
  const count = cart.reduce((s, l) => s + l.quantity, 0);
  const shop = catalog?.shops.find((s) => s.city === city);
  let quote: ReturnType<typeof quoteCart> | null = null,
    cartError = "";
  try {
    if (catalog && city && cart.length) quote = quoteCart(catalog, city, cart);
  } catch (e) {
    cartError = e instanceof Error ? e.message : "Refresh your cart.";
  }
  const openCart = () => {
    setError("");
    setSelected(null);
    setPanel("cart");
  };
  const saveProfile = async (input: Omit<CustomerProfile, "id">) => {
    setBusy(true);
    setError("");
    try {
      await storeRequest("/api/store/customer", { action: "profile", input });
      if (guestAddress && guestAddress.city === input.city) {
        const saved = await storeRequest<{ result: string }>(
          "/api/store/customer",
          {
            action: "address",
            input: {
              ...guestAddress,
              id: undefined,
              label: guestAddress.label || "Home",
            },
          },
        );
        setAddressId(saved.result);
        setGuestAddress(null);
        localStorage.removeItem("rustic-customer-address");
      }
      await refreshCustomer();
      setPanel(pendingCheckout.current ? "cart" : null);
      setNotice(tr("Profile saved.", "تم حفظ الملف الشخصي."));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const saveAddress = async (input: Partial<CustomerAddress>) => {
    setBusy(true);
    setError("");
    try {
      if (authId && snapshot.profile) {
        const saved = await storeRequest<{ result: string }>(
          "/api/store/customer",
          { action: "address", input },
        );
        setAddressId(saved.result);
        await refreshCustomer();
      } else {
        setGuestAddress(input);
        localStorage.setItem("rustic-customer-address", JSON.stringify(input));
      }
      setPanel(pendingCheckout.current ? "cart" : null);
      setNotice(tr("Delivery location saved.", "تم حفظ موقع التوصيل."));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const checkout = async (notes: string, payment: "cash" | "card") => {
    pendingCheckout.current = true;
    setError("");
    if (!authId) {
      setPanel("auth");
      return;
    }
    if (!snapshot.profile) {
      setPanel("profile");
      return;
    }
    if (!address) {
      setPanel("address");
      return;
    }
    if (
      !city ||
      !quote ||
      !shop?.accepting_orders ||
      shop.delivery_fee === null
    )
      return;
    setBusy(true);
    try {
      if (payment === "card") {
        const input = {
          city,
          address_id: address.id,
          lines: cart,
          notes,
          expected_total: quote.total,
          expected_delivery_fee: shop.delivery_fee,
        };
        const signature = JSON.stringify(input);
        if (cardCheckoutKey.current?.input !== signature)
          cardCheckoutKey.current = {
            input: signature,
            key: crypto.randomUUID(),
          };
        const result = await storeRequest<{ checkout_id: string }>(
          "/api/store/payments",
          {
            action: "create",
            input: { ...input, checkout_key: cardCheckoutKey.current.key },
          },
        );
        setActivePayment(result.checkout_id);
        setGatewayPayment(null);
        localStorage.setItem("rustic-pending-payment", result.checkout_id);
        setPanel("payment");
        return;
      }
      if (!checkoutKey.current) checkoutKey.current = crypto.randomUUID();
      const result = await storeRequest<{ result: string }>(
        "/api/store/customer",
        {
          action: "checkout",
          input: {
            city,
            address_id: address.id,
            payment: "cash",
            lines: cart,
            notes,
            checkout_key: checkoutKey.current,
            expected_total: quote.total,
            expected_delivery_fee: shop.delivery_fee,
          },
        },
      );
      await refreshCustomer();
      setCart([]);
      setCheckoutNotes("");
      setCheckoutPayment("cash");
      checkoutKey.current = "";
      setActiveOrder(result.result);
      setPanel("orders");
      pendingCheckout.current = false;
      setNotice(
        tr(
          "Order placed. Waiting for restaurant confirmation.",
          "تم إرسال الطلب، بانتظار تأكيد المطعم.",
        ),
      );
    } catch (e) {
      setError((e as Error).message);
      await loadCatalog(city).catch(() => {});
      setFrameVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  };
  const signOut = async () => {
    if (liveConfigured) await stopPhoneNotifications(true).catch(() => {});
    await getBrowserClient()?.auth.signOut({ scope: "local" });
    setAuthId(null);
    setSnapshot(emptySnapshot);
    setGuestAddress(null);
    setAddressId("");
    setCart([]);
    setCheckoutNotes("");
    setCheckoutPayment("cash");
    setNotificationPrompt(false);
    rememberedAddress.current = "";
    notificationShown.current = null;
    setActivePayment(null);
    setGatewayPayment(null);
    cardCheckoutKey.current = null;
    localStorage.removeItem("rustic-pending-payment");
    setPanel(null);
    localStorage.removeItem("rustic-customer-address");
    pendingCheckout.current = false;
  };
  if (!loaded)
    return (
      <div className="store-app store-loading">
        <img src="/logo.png" alt="Rustic Grill" />
        <p>Loading your menu…</p>
      </div>
    );
  return (
    <div
      className={`store-app ${ar ? "store-ar" : ""}`}
      dir={ar ? "rtl" : "ltr"}
      lang={language}
    >
      {authReady && (
        <PhoneNotificationListener
          customer
          onOpen={(id) => {
            setActiveOrder(id);
            pendingNotification.current = !authId;
            setPanel(authId ? "orders" : "auth");
          }}
        />
      )}
      {city && (
        <header className="store-toolbar">
          <button
            className="store-city"
            onClick={() => {
              setError("");
              setPanel("city");
            }}
          >
            <MapPin size={17} />
            <span>
              <small>{tr("Deliver to", "التوصيل إلى")}</small>
              <b>{cityName(city)}</b>
            </span>
            <ChevronDown size={15} />
          </button>
          <div>
            <button
              aria-label={tr("Your account", "حسابك")}
              onClick={() => {
                setError("");
                setPanel(authId ? "profile" : "auth");
              }}
            >
              <UserRound size={19} />
              <span>{tr("Account", "حسابي")}</span>
            </button>
            <button
              className="store-cart-icon"
              onClick={openCart}
              aria-label={tr(
                `Cart${count ? `, ${count} items` : ""}`,
                `السلة${count ? `، ${count} عناصر` : ""}`,
              )}
            >
              <ShoppingBag size={19} />
              <span>{tr("Cart", "السلة")}</span>
              {count > 0 && <b>{count}</b>}
            </button>
            <a className="store-staff-entry" href="/login">
              <LogIn size={16} />
              <span>{tr("Staff login", "دخول الموظفين")}</span>
            </a>
          </div>
        </header>
      )}
      {!liveConfigured && (
        <div className="store-demo">
          {tr(
            "Demo — fictional orders and people",
            "نسخة تجريبية — بيانات وطلبات وهمية",
          )}
        </div>
      )}
      {city ? (
        <CustomerMenuFrame
          key={`${city}:${frameVersion}`}
          frame={frame}
          city={city}
          language={language}
        />
      ) : (
        <main className="store-welcome">
          <nav
            className="store-welcome-nav"
            aria-label={tr("Welcome", "مرحباً")}
          >
            <button
              type="button"
              className="store-language"
              lang={ar ? "en" : "ar"}
              onClick={() => {
                const next = ar ? "en" : "ar";
                setLanguage(next);
                localStorage.setItem("rustic-customer-language", next);
              }}
            >
              {ar ? "English" : "العربية"}
            </button>
            <a className="store-staff-entry" href="/login">
              <LogIn size={16} aria-hidden="true" />
              {tr("Staff login", "دخول الموظفين")}
            </a>
          </nav>
          <div className="store-welcome-content">
            <div className="store-welcome-brand">
              <img
                src="/logo.png"
                width={501}
                height={270}
                alt="Rustic Grill"
              />
              <span lang="ar" dir="rtl">
                يعبي قلبك
              </span>
            </div>
            <div className="store-welcome-heading">
              <p className="store-welcome-step">
                {tr("LET’S GET YOUR ORDER STARTED", "لنبدأ طلبك")}
              </p>
              <h1>{tr("Choose your city", "اختر مدينتك")}</h1>
              <p>
                {tr(
                  "Your local menu is one tap away. Where would you like us to deliver?",
                  "قائمة فرعك على بُعد ضغطة. إلى أين نوصّل طلبك؟",
                )}
              </p>
            </div>
            <CustomerCityPicker
              catalog={catalog}
              ar={ar}
              onSelect={switchCity}
            />
            <p className="store-welcome-note">
              {tr(
                "Next, add your delivery address. You can change it anytime.",
                "بعدها، أضف عنوان التوصيل. يمكنك تغييره في أي وقت.",
              )}
            </p>
          </div>
        </main>
      )}
      {city && picked && (
        <footer className="store-add-bar">
          <span>
            <strong>{ar ? picked.config.ar : picked.config.en}</strong>
            <small>SAR {money(picked.price, true)}</small>
          </span>
          <button
            className="store-primary"
            disabled={!catalog || !itemAvailable(catalog, picked, city)}
            onClick={() => {
              setError("");
              setPanel(null);
              setCustomizing(picked.id);
            }}
          >
            {catalog && itemAvailable(catalog, picked, city) ? (
              <>
                <Plus size={19} />
                {tr("Add to order", "أضف إلى الطلب")}
              </>
            ) : (
              tr("Sold out", "غير متوفر")
            )}
          </button>
        </footer>
      )}
      {notice && (
        <div className="store-toast" role="status">
          <Check size={18} />
          {notice}
        </div>
      )}
      {error && !panel && !customizing && (
        <div className="store-error-banner" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}
      {customizing && catalog && city && (
        <CustomizeItem
          item={catalog.items.find((i) => i.id === customizing)!}
          catalog={catalog}
          city={city}
          ar={ar}
          initialSide={side}
          onClose={() => setCustomizing(null)}
          onAdd={(line) => {
            setCart((previous) => {
              const old = previous.find((l) => l.key === line.key);
              return old
                ? previous.map((l) =>
                    l.key === line.key
                      ? {
                          ...l,
                          quantity: Math.min(20, l.quantity + line.quantity),
                        }
                      : l,
                  )
                : [...previous, line];
            });
            setCustomizing(null);
            setNotice(tr("Added to your order.", "تمت الإضافة إلى طلبك."));
          }}
        />
      )}
      {panel === "city" && (
        <StoreDialog
          title={tr("Choose your city", "اختر مدينتك")}
          onClose={() => setPanel(null)}
        >
          <CustomerCityPicker
            catalog={catalog}
            ar={ar}
            selected={city}
            onSelect={switchCity}
          />
        </StoreDialog>
      )}
      {panel === "auth" && (
        <AuthDialog
          ar={ar}
          error={error}
          setError={setError}
          onClose={() => setPanel(null)}
          onDemo={() => setAuthId("demo")}
          onSignedIn={async () => {
            const next = await refreshCustomer();
            if (paymentReturn.current && activePayment) {
              setPanel("payment");
              return;
            }
            if (pendingNotification.current) {
              pendingNotification.current = false;
              setPanel("orders");
              return;
            }
            setPanel(
              next.profile
                ? pendingCheckout.current
                  ? "cart"
                  : null
                : "profile",
            );
          }}
        />
      )}
      {panel === "profile" && (
        <StoreDialog
          title={tr("Your Rustic account", "حسابك في رستك")}
          onClose={() => setPanel(null)}
        >
          <ErrorText error={error} />
          {authId ? (
            <>
              <ProfileForm
                key={snapshot.profile?.id || "new-profile"}
                profile={snapshot.profile}
                city={city || "madinah"}
                ar={ar}
                busy={busy}
                onSave={saveProfile}
              />
              <div className="store-profile-links">
                <button
                  onClick={() => {
                    setActiveOrder(null);
                    setPanel("orders");
                  }}
                >
                  <Package size={19} />
                  {tr("My orders", "طلباتي")}
                  <span>{snapshot.orders.length}</span>
                </button>
                <button onClick={() => setPanel("address")}>
                  <MapPin size={19} />
                  {tr("Saved delivery addresses", "عناوين التوصيل")}
                  <span>{snapshot.addresses.length}</span>
                </button>
                {activePayment && (
                  <button onClick={() => setPanel("payment")}>
                    <ShoppingBag size={19} />
                    {tr("Resume test payment", "متابعة الدفع التجريبي")}
                  </button>
                )}
                <button onClick={() => void signOut()}>
                  <LogOut size={19} />
                  {tr("Sign out", "تسجيل الخروج")}
                </button>
              </div>
              {snapshot.profile && (
                <PhoneNotificationSettings
                  controller={notifications}
                  customer
                  ar={ar}
                  compact
                />
              )}
            </>
          ) : (
            <button className="store-primary" onClick={() => setPanel("auth")}>
              {tr("Sign in", "تسجيل الدخول")}
            </button>
          )}
          <a className="store-staff-link" href="/login">
            {tr("Staff & driver sign in", "دخول الموظفين والسائقين")}
          </a>
        </StoreDialog>
      )}
      {panel === "address" && city && (
        <AddressDialog
          key={city}
          city={city}
          ar={ar}
          addresses={addresses}
          initial={
            address || guestAddress?.city === city
              ? address || guestAddress
              : null
          }
          busy={busy}
          error={error}
          onSave={saveAddress}
          onSelect={(id) => {
            setAddressId(id);
            checkoutKey.current = "";
            setPanel(pendingCheckout.current ? "cart" : null);
          }}
          onClose={() => setPanel(pendingCheckout.current ? "cart" : null)}
        />
      )}
      {panel === "cart" && (
        <CartDialog
          ar={ar}
          catalog={catalog}
          city={city}
          cart={cart}
          setCart={setCart}
          quote={quote}
          cartError={cartError}
          error={error}
          busy={busy}
          shop={shop}
          address={
            address || guestAddress?.city === city
              ? address || guestAddress
              : null
          }
          profileReady={!!snapshot.profile}
          authReady={!!authId}
          notes={checkoutNotes}
          setNotes={setCheckoutNotes}
          payment={checkoutPayment}
          setPayment={setCheckoutPayment}
          onAddress={() => {
            pendingCheckout.current = true;
            setPanel("address");
          }}
          onClose={() => {
            pendingCheckout.current = false;
            setPanel(null);
          }}
          onCheckout={checkout}
        />
      )}
      {panel === "payment" && activePayment && (
        <StoreDialog
          title={tr("Test card checkout", "الدفع بالبطاقة التجريبية")}
          onClose={() => setPanel(null)}
        >
          <CustomerPayment
            checkoutId={activePayment}
            gatewayId={gatewayPayment}
            ar={ar}
            onRetry={() => {
              cardCheckoutKey.current = null;
              setGatewayPayment(null);
              setActivePayment(null);
              localStorage.removeItem("rustic-pending-payment");
              setPanel("cart");
            }}
            onOrder={(id) => {
              void refreshCustomer()
                .then(() => {
                  setCart([]);
                  setCheckoutNotes("");
                  setCheckoutPayment("cash");
                  checkoutKey.current = "";
                  cardCheckoutKey.current = null;
                  setActivePayment(null);
                  setGatewayPayment(null);
                  paymentReturn.current = false;
                  localStorage.removeItem("rustic-pending-payment");
                  pendingCheckout.current = false;
                  setActiveOrder(id);
                  setPanel("orders");
                  setNotice(
                    tr(
                      "Test payment confirmed. Your TEST order was sent to the branch.",
                      "تم تأكيد الدفع التجريبي وإرسال طلبك التجريبي للفرع.",
                    ),
                  );
                })
                .catch((e) => setError(e.message));
            }}
          />
        </StoreDialog>
      )}
      {panel === "orders" && (
        <StoreDialog
          title={tr("Your orders", "طلباتك")}
          onClose={() => setPanel(null)}
        >
          {currentOrder ? (
            <>
              <button
                className="store-text-button"
                onClick={() => setActiveOrder(null)}
              >
                {tr("← All orders", "جميع الطلبات ←")}
              </button>
              <CustomerOrderView order={currentOrder} ar={ar} />
            </>
          ) : (
            <div className="store-order-list">
              {snapshot.orders.length ? (
                snapshot.orders.map((order) => (
                  <button
                    key={order.id}
                    onClick={() => setActiveOrder(order.id)}
                  >
                    <span>
                      <b>#{order.reference}</b>
                      <small>
                        {riyadhDate(order.created_at, {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    </span>
                    <span>
                      <strong>{customerStage(order, ar).label}</strong>
                      <small>
                        SAR {money(order.food_total + order.delivery_fee, true)}
                      </small>
                    </span>
                  </button>
                ))
              ) : (
                <p>
                  {tr("Your orders will appear here.", "ستظهر طلباتك هنا.")}
                </p>
              )}
            </div>
          )}
          {authId && snapshot.profile && (
            <button
              className="store-alert-row"
              onClick={() => setNotificationPrompt(true)}
            >
              <Bell size={18} />
              <span>{tr("Order notifications", "إشعارات الطلب")}</span>
              <small>
                {tr(
                  notifications.enabled ? "On" : "Enable",
                  notifications.enabled ? "مفعلة" : "تفعيل",
                )}
              </small>
            </button>
          )}
        </StoreDialog>
      )}
      {notificationPrompt && authId && snapshot.profile && (
        <NotificationPrompt
          controller={notifications}
          ar={ar}
          onClose={dismissNotificationPrompt}
        />
      )}
    </div>
  );
}

function CustomerMenuFrame({
  frame,
  city,
  language,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  city: City;
  language: "en" | "ar";
}) {
  // The menu owns subsequent language changes; keep its document mounted when
  // those changes are reported to the customer toolbar and dialogs.
  const [initialLanguage] = useState(language);
  return (
    <iframe
      ref={frame}
      src={`/customer-menu/index.html?lang=${initialLanguage}#${city}`}
      title="Rustic Grill menu"
      className="store-menu-frame"
    />
  );
}

function StoreDialog({
  title,
  onClose,
  children,
  footer,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`store-dialog ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="store-dialog-head">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      <div className="store-dialog-body">{children}</div>
      {footer}
    </dialog>
  );
}
function ErrorText({ error }: { error: string }) {
  return error ? (
    <p className="store-form-error" role="alert">
      {error}
    </p>
  ) : null;
}
function AuthDialog({
  ar,
  error,
  setError,
  onClose,
  onDemo,
  onSignedIn,
}: {
  ar: boolean;
  error: string;
  setError: (error: string) => void;
  onClose: () => void;
  onDemo: () => void;
  onSignedIn: () => Promise<void>;
}) {
  const [signup, setSignup] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const tr = (en: string, a: string) => text(ar, en, a);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const db = getBrowserClient();
      if (!db) {
        onDemo();
        await onSignedIn();
        return;
      }
      const result = signup
        ? await db.auth.signUp({
            email: email.trim(),
            password,
            options: { emailRedirectTo: window.location.origin + "/" },
          })
        : await db.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (signup && !result.data.session) {
        setMessage(
          tr(
            "Check your email to confirm your account, then sign in here.",
            "تحقق من بريدك الإلكتروني لتأكيد الحساب، ثم سجل الدخول.",
          ),
        );
        setSignup(false);
      } else await onSignedIn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <StoreDialog
      title={
        signup
          ? tr("Create your account", "أنشئ حسابك")
          : tr("Welcome back", "أهلاً بعودتك")
      }
      onClose={onClose}
    >
      <p className="store-muted">
        {tr(
          "Save your addresses and follow every order.",
          "احفظ عناوينك وتابع كل طلب.",
        )}
      </p>
      <ErrorText error={error} />
      {message && (
        <p className="store-success" role="status">
          {message}
        </p>
      )}
      <form className="store-form" onSubmit={submit}>
        <label>
          {tr("Email", "البريد الإلكتروني")}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>
        <label>
          {tr("Password", "كلمة المرور")}
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={signup ? "new-password" : "current-password"}
          />
        </label>
        <button className="store-primary" disabled={busy}>
          {busy ? <LoaderCircle size={18} className="spin" /> : null}
          {signup
            ? tr("Create account", "إنشاء حساب")
            : tr("Sign in", "تسجيل الدخول")}
        </button>
      </form>
      <button
        className="store-text-button"
        onClick={() => {
          setSignup(!signup);
          setError("");
        }}
      >
        {signup
          ? tr("Already have an account? Sign in", "لديك حساب؟ تسجيل الدخول")
          : tr("New to Rustic? Create an account", "جديد في رستك؟ أنشئ حساباً")}
      </button>
      <a className="store-staff-link" href="/login">
        {tr("Staff & driver sign in", "دخول الموظفين والسائقين")}
      </a>
    </StoreDialog>
  );
}
function ProfileForm({
  profile,
  city,
  ar,
  busy,
  onSave,
}: {
  profile: CustomerProfile | null;
  city: City;
  ar: boolean;
  busy: boolean;
  onSave: (input: Omit<CustomerProfile, "id">) => Promise<void>;
}) {
  const [name, setName] = useState(profile?.name || ""),
    [phone, setPhone] = useState(profile?.phone || "");
  const tr = (en: string, a: string) => text(ar, en, a);
  return (
    <form
      className="store-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ name, phone, city, language: ar ? "ar" : "en" });
      }}
    >
      <label>
        {tr("Your name", "اسمك")}
        <input
          required
          value={name}
          maxLength={150}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {tr("Contact number", "رقم التواصل")}
        <input
          type="tel"
          required
          value={phone}
          autoComplete="tel"
          placeholder="+966…"
          pattern="\+?[0-9 ()-]{8,20}"
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>
      <p className="store-muted">
        {tr(
          "Your restaurant and assigned driver use this number for your delivery.",
          "يستخدم المطعم والسائق المعيّن هذا الرقم للتواصل بشأن التوصيل.",
        )}
      </p>
      <button className="store-primary" disabled={busy}>
        {busy ? <LoaderCircle size={18} className="spin" /> : null}
        {tr("Save profile", "حفظ الملف الشخصي")}
      </button>
    </form>
  );
}

function AddressDialog({
  city,
  ar,
  addresses,
  initial,
  busy,
  error,
  onSave,
  onSelect,
  onClose,
}: {
  city: City;
  ar: boolean;
  addresses: CustomerAddress[];
  initial: Partial<CustomerAddress> | null;
  busy: boolean;
  error: string;
  onSave: (input: Partial<CustomerAddress>) => Promise<void>;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Partial<CustomerAddress>>(
      initial || { label: "Home", city, address: "", district: "", notes: "" },
    ),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<AddressResult[]>([]),
    [searching, setSearching] = useState(false),
    [localError, setLocalError] = useState("");
  const [editing, setEditing] = useState(addresses.length === 0);
  const [pinLookup, setPinLookup] = useState<{
      point: MapPoint;
      overwrite: boolean;
    } | null>(null),
    [resolvingPin, setResolvingPin] = useState(false),
    [pinMessage, setPinMessage] = useState("");
  const addressEdits = useRef(0),
    districtEdits = useRef(0);
  const manuallyEdited = useRef({
    address: !!initial?.address,
    district: !!initial?.district,
  });
  const tr = (en: string, a: string) => text(ar, en, a);
  const pickup = branchCoordinates(
    BRANCH_LOCATIONS.find((b) => b.id === cityBranch[city]),
  )!;
  useEffect(() => {
    if (!pinLookup) return;
    const controller = new AbortController();
    const addressVersion = addressEdits.current,
      districtVersion = districtEdits.current;
    setResolvingPin(true);
    setPinMessage("");
    const timer = setTimeout(
      () => {
        void storeRequest<{ results: AddressResult[] }>(
          "/api/store/maps",
          { action: "reverse", point: pinLookup.point },
          controller.signal,
        )
          .then(({ results }) => {
            if (controller.signal.aborted) return;
            const result = results[0];
            if (!result) {
              setPinMessage(
                ar
                  ? "لم نعثر على عنوان لهذه النقطة. أدخل التفاصيل أدناه."
                  : "No street address found for this pin. Enter the details below.",
              );
              return;
            }
            const fillAddress =
              addressVersion === addressEdits.current &&
              (pinLookup.overwrite || !manuallyEdited.current.address);
            const fillDistrict =
              districtVersion === districtEdits.current &&
              (pinLookup.overwrite || !manuallyEdited.current.district);
            setDraft((current) => {
              if (
                current.latitude !== pinLookup.point.latitude ||
                current.longitude !== pinLookup.point.longitude
              )
                return current;
              return {
                ...current,
                ...(fillAddress ? { address: result.address } : {}),
                ...(fillDistrict && result.district
                  ? { district: result.district }
                  : {}),
              };
            });
            setPinMessage(
              fillAddress
                ? ar
                  ? "تم تعبئة عنوان النقطة. راجع التفاصيل وأضف رقم المبنى."
                  : "Address filled from your pin. Review it and add your building details."
                : ar
                  ? "تم تحديث النقطة. استخدم زر تعبئة العنوان لتحديث النص الذي أدخلته."
                  : "Pin updated. Use Fill address from pin to replace your typed street address.",
            );
          })
          .catch(() => {
            if (!controller.signal.aborted)
              setPinMessage(
                ar
                  ? "البحث عن العنوان غير متاح. أدخل التفاصيل أدناه."
                  : "Address lookup is unavailable. Enter the address below; your pin is saved.",
              );
          })
          .finally(() => {
            if (!controller.signal.aborted) setResolvingPin(false);
          });
      },
      pinLookup.overwrite ? 0 : 500,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pinLookup, ar]);
  const pickPoint = (point: MapPoint) => {
    setDraft((current) => ({ ...current, ...point }));
    setLocalError("");
    setPinLookup({ point, overwrite: false });
  };
  const editSavedAddress = (address: CustomerAddress) => {
    setEditing(true);
    setPinLookup(null);
    setResolvingPin(false);
    setPinMessage("");
    manuallyEdited.current = { address: true, district: true };
    addressEdits.current++;
    districtEdits.current++;
    setDraft(address);
  };
  const search = async () => {
    if (query.trim().length < 3) return;
    setSearching(true);
    setLocalError("");
    try {
      const result = await storeRequest<{ results: AddressResult[] }>(
        "/api/store/maps",
        { action: "search", query, city },
      );
      setResults(result.results);
    } catch (e) {
      setLocalError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };
  const useLocation = () => {
    if (!navigator.geolocation) {
      setLocalError(
        tr(
          "Location is unavailable. Drop a pin instead.",
          "الموقع غير متاح، حدد نقطة على الخريطة.",
        ),
      );
      return;
    }
    setSearching(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        pickPoint({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
        });
        setSearching(false);
      },
      () => {
        setLocalError(
          tr(
            "Allow location access, or drop a pin on the map.",
            "اسمح بالوصول إلى الموقع أو حدد نقطة على الخريطة.",
          ),
        );
        setSearching(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  };
  const point = isMapPoint(draft) ? draft : null;
  return (
    <StoreDialog
      title={tr("Delivery location", "موقع التوصيل") + " · " + cityName(city)}
      onClose={onClose}
      className="store-address-dialog"
    >
      {addresses.length > 0 && !editing && (
        <div className="store-saved-addresses">
          <button
            className="store-text-button"
            onClick={() => {
              setEditing(true);
              setPinLookup(null);
              setResolvingPin(false);
              setPinMessage("");
              manuallyEdited.current = { address: false, district: false };
              addressEdits.current++;
              districtEdits.current++;
              setDraft({
                label: "Home",
                city,
                address: "",
                district: "",
                notes: "",
              });
            }}
          >
            <Plus size={17} />
            {tr("Add another place", "إضافة مكان آخر")}
          </button>
          {addresses.map((a) => (
            <div key={a.id}>
              <button onClick={() => onSelect(a.id)}>
                <MapPin size={17} />
                <span>
                  <strong>{a.label}</strong>
                  <small>{a.address}</small>
                </span>
              </button>
              <button
                className="store-text-button"
                onClick={() => editSavedAddress(a)}
              >
                {tr("Edit", "تعديل")}
              </button>
            </div>
          ))}
        </div>
      )}
      {editing && addresses.length > 0 && (
        <button className="store-text-button" onClick={() => setEditing(false)}>
          {tr("← Saved places", "العناوين المحفوظة ←")}
        </button>
      )}
      {editing && (
        <>
          <ErrorText error={error || localError} />
          <div className="store-address-search">
            <input
              aria-label={tr(
                "Search delivery address",
                "ابحث عن عنوان التوصيل",
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void search();
                }
              }}
              placeholder={tr(
                "Search a street or full address",
                "ابحث عن شارع أو عنوان كامل",
              )}
            />
            <button
              className="store-secondary"
              disabled={searching || query.trim().length < 3}
              onClick={() => void search()}
            >
              {searching ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                tr("Search", "بحث")
              )}
            </button>
          </div>
          {!!results.length && (
            <div className="store-address-results">
              {results.map((result, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setPinLookup(null);
                    setResolvingPin(false);
                    setPinMessage("");
                    manuallyEdited.current = {
                      address: false,
                      district: false,
                    };
                    addressEdits.current++;
                    districtEdits.current++;
                    setDraft((d) => ({
                      ...d,
                      address: result.address,
                      district: result.district || cityName(city),
                      latitude: result.latitude,
                      longitude: result.longitude,
                    }));
                    setResults([]);
                  }}
                >
                  {result.address}
                </button>
              ))}
            </div>
          )}
          <button
            className="store-text-button"
            disabled={searching}
            onClick={useLocation}
          >
            <LocateFixed size={16} />
            {tr("Use my current location", "استخدم موقعي الحالي")}
          </button>
          <p className="store-muted">
            {tr(
              "Search or drop a pin at your entrance. Location access is optional.",
              "ابحث أو حدد نقطة عند المدخل. السماح بالموقع اختياري.",
            )}
          </p>
          <DeliveryMap
            pickup={pickup}
            destination={point}
            onPick={pickPoint}
            label={tr("Choose delivery pin", "حدد موقع التوصيل")}
          />
          <button
            className="store-text-button"
            disabled={!point || resolvingPin}
            onClick={() => {
              if (point)
                setPinLookup({
                  point: {
                    latitude: point.latitude!,
                    longitude: point.longitude!,
                  },
                  overwrite: true,
                });
            }}
          >
            {resolvingPin ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <MapPin size={16} />
            )}
            {tr(
              resolvingPin ? "Looking up your pin…" : "Fill address from pin",
              resolvingPin
                ? "جارٍ البحث عن عنوان النقطة…"
                : "تعبئة العنوان من النقطة",
            )}
          </button>
          {pinMessage && (
            <p className="store-muted" role="status">
              {pinMessage}
            </p>
          )}
          <form
            className="store-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!point) {
                setLocalError(
                  tr(
                    "Confirm your delivery pin on the map.",
                    "حدد نقطة التوصيل على الخريطة.",
                  ),
                );
                return;
              }
              void onSave({ ...draft, city });
            }}
          >
            <fieldset className="store-place-types">
              <legend>
                {tr("Save this place as", "احفظ هذا المكان باسم")}
              </legend>
              {[
                ["Home", "المنزل"],
                ["Work", "العمل"],
                ["Hangout", "مكان تجمع"],
                ["Other", "آخر"],
              ].map(([value, arabic]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={draft.label === value}
                  onClick={() =>
                    setDraft((current) => ({ ...current, label: value }))
                  }
                >
                  {tr(value, arabic)}
                </button>
              ))}
            </fieldset>
            <div className="store-two-columns">
              {!["Home", "Work", "Hangout"].includes(draft.label || "") && (
                <label>
                  {tr("Address label", "اسم العنوان")}
                  <input
                    value={draft.label || ""}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, label: e.target.value }))
                    }
                    required
                    maxLength={60}
                  />
                </label>
              )}
              <label>
                {tr("District", "الحي")}
                <input
                  value={draft.district || ""}
                  onChange={(e) => {
                    districtEdits.current++;
                    manuallyEdited.current.district = true;
                    setDraft((d) => ({ ...d, district: e.target.value }));
                  }}
                  required
                  maxLength={100}
                />
              </label>
            </div>
            <label>
              {tr("Full address", "العنوان الكامل")}
              <textarea
                required
                minLength={5}
                maxLength={500}
                value={draft.address || ""}
                onChange={(e) => {
                  addressEdits.current++;
                  manuallyEdited.current.address = true;
                  setDraft((d) => ({ ...d, address: e.target.value }));
                }}
                autoComplete="street-address"
              />
            </label>
            <details className="store-disclosure">
              <summary>
                {tr("Building & delivery notes", "المبنى وملاحظات التوصيل")}
                <small>{tr("Optional", "اختياري")}</small>
                <ChevronDown size={16} />
              </summary>
              <label>
                {tr(
                  "Building, floor and delivery instructions",
                  "المبنى والطابق وتعليمات التوصيل",
                )}
                <textarea
                  value={draft.notes || ""}
                  maxLength={1000}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, notes: e.target.value }))
                  }
                />
              </label>
            </details>
            <button className="store-primary" disabled={busy || !point}>
              {busy ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <Check size={18} />
              )}{" "}
              {tr("Confirm delivery location", "تأكيد موقع التوصيل")}
            </button>
          </form>
        </>
      )}
    </StoreDialog>
  );
}

function CustomizeItem({
  item,
  catalog,
  city,
  ar,
  initialSide,
  onClose,
  onAdd,
}: {
  item: MenuItem;
  catalog: Catalog;
  city: City;
  ar: boolean;
  initialSide?: string;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const [quantity, setQuantity] = useState(1),
    [side, setSide] = useState(
      initialSide || item.config.side || item.config.opts?.[0]?.img || "",
    ),
    [choice, setChoice] = useState(item.config.choose?.[0]?.[0] || ""),
    [extras, setExtras] = useState<string[]>([]);
  const tr = (en: string, a: string) => text(ar, en, a);
  const names = catalog.settings.sideNames as Record<string, [string, string]>;
  const line = {
    key: JSON.stringify([item.id, side, choice, [...extras].sort()]),
    item_id: item.id,
    quantity,
    side: side || undefined,
    choice: choice || undefined,
    extras,
  };
  let total = 0,
    error = "";
  try {
    total = quoteCart(catalog, city, [line]).total;
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <StoreDialog title={ar ? item.config.ar : item.config.en} onClose={onClose}>
      <img
        className="store-customize-photo"
        src={itemImage(item)}
        alt={item.config.en}
      />
      <p className="store-muted">{ar ? item.config.dar : item.config.den}</p>
      <div className="store-customize-options">
        {item.config.opts && (
          <fieldset>
            <legend>{tr("Choose your option", "اختر الإضافة")}</legend>
            {item.config.opts.map((o) => (
              <label key={o.img}>
                <input
                  type="radio"
                  name="dish-option"
                  checked={side === o.img}
                  onChange={() => setSide(o.img)}
                />
                {ar ? o.ar : o.en}
              </label>
            ))}
          </fieldset>
        )}
        {!item.config.opts && item.config.side && (
          <fieldset>
            <legend>{tr("Included side", "الطبق الجانبي المشمول")}</legend>
            {Object.entries(names)
              .filter(([id]) =>
                item.config.side === "salad" ? id === "salad" : id !== "salad",
              )
              .map(([id, n]) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="included-side"
                    checked={side === id}
                    onChange={() => setSide(id)}
                  />
                  {ar ? n[1] : n[0]}
                </label>
              ))}
          </fieldset>
        )}
        {item.config.choose && !item.config.opts && (
          <fieldset>
            <legend>{tr("Choose one", "اختر واحداً")}</legend>
            {item.config.choose.map((c) => (
              <label key={c[0]}>
                <input
                  type="radio"
                  name="choice"
                  checked={choice === c[0]}
                  onChange={() => setChoice(c[0])}
                />
                {ar ? c[1] : c[0]}
              </label>
            ))}
          </fieldset>
        )}
        {catalog.items.some(
          (i) =>
            ["sauce", "addon"].includes(i.config.kind || "") &&
            itemAvailable(catalog, i, city),
        ) && (
          <details>
            <summary>{tr("Sauces & extras", "الصوص والإضافات")}</summary>
            <div>
              {catalog.items
                .filter(
                  (i) =>
                    ["sauce", "addon"].includes(i.config.kind || "") &&
                    itemAvailable(catalog, i, city),
                )
                .map((extra) => (
                  <label key={extra.id}>
                    <input
                      type="checkbox"
                      checked={extras.includes(extra.id)}
                      disabled={
                        !extras.includes(extra.id) && extras.length >= 10
                      }
                      onChange={(e) =>
                        setExtras((old) =>
                          e.target.checked
                            ? [...old, extra.id]
                            : old.filter((id) => id !== extra.id),
                        )
                      }
                    />
                    <span>{ar ? extra.config.ar : extra.config.en}</span>
                    <b>+ SAR {money(extra.price, true)}</b>
                  </label>
                ))}
            </div>
          </details>
        )}
      </div>
      <div className="store-quantity">
        <button
          disabled={quantity === 1}
          onClick={() => setQuantity((q) => q - 1)}
          aria-label="Decrease quantity"
        >
          <Minus size={18} />
        </button>
        <strong>{quantity}</strong>
        <button
          disabled={quantity === 20}
          onClick={() => setQuantity((q) => q + 1)}
          aria-label="Increase quantity"
        >
          <Plus size={18} />
        </button>
      </div>
      <ErrorText error={error} />
      <button
        className="store-primary store-full"
        disabled={!!error}
        onClick={() => onAdd(line)}
      >
        <ShoppingBag size={18} />
        {tr("Add to order", "أضف إلى الطلب")} · SAR {money(total, true)}
      </button>
    </StoreDialog>
  );
}

function CartDialog({
  ar,
  catalog,
  city,
  cart,
  setCart,
  quote,
  cartError,
  error,
  busy,
  shop,
  address,
  authReady,
  profileReady,
  notes,
  setNotes,
  payment,
  setPayment,
  onAddress,
  onClose,
  onCheckout,
}: {
  ar: boolean;
  catalog: Catalog | null;
  city: City | null;
  cart: CartLine[];
  setCart: (next: CartLine[]) => void;
  quote: ReturnType<typeof quoteCart> | null;
  cartError: string;
  error: string;
  busy: boolean;
  shop: Catalog["shops"][number] | undefined;
  address: Partial<CustomerAddress> | null;
  authReady: boolean;
  profileReady: boolean;
  notes: string;
  setNotes: (notes: string) => void;
  payment: "cash" | "card";
  setPayment: (payment: "cash" | "card") => void;
  onAddress: () => void;
  onClose: () => void;
  onCheckout: (notes: string, payment: "cash" | "card") => Promise<void>;
}) {
  const [cardEnabled, setCardEnabled] = useState(false);
  const [cardLoaded, setCardLoaded] = useState(false);
  useEffect(() => {
    let disposed = false;
    // Availability is public and must not wait on a Supabase session lock.
    void fetch("/api/store/payments?config=1", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Payment availability unavailable");
        return response.json() as Promise<{ enabled: boolean }>;
      })
      .then((data) => {
        if (!disposed) setCardEnabled(data.enabled);
      })
      .catch(() => {})
      .finally(() => {
        if (!disposed) setCardLoaded(true);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const tr = (en: string, a: string) => text(ar, en, a);
  const total =
    quote && shop?.delivery_fee !== null && shop?.delivery_fee !== undefined
      ? money(quote.total + shop.delivery_fee, true)
      : null;
  const footer = cart.length ? (
    <div className="store-checkout-footer">
      <div className="store-checkout-total">
        <small>{tr("Total", "الإجمالي")}</small>
        <strong>{total ? "SAR " + total : "—"}</strong>
      </div>
      <button
        className="store-primary store-full"
        disabled={
          busy ||
          (payment === "card" && !cardEnabled) ||
          !!cartError ||
          !shop?.accepting_orders ||
          shop.delivery_fee === null ||
          !city
        }
        onClick={() => void onCheckout(notes, payment)}
      >
        {busy ? <LoaderCircle size={19} className="spin" /> : null}
        {!authReady
          ? tr("Sign in to order", "سجل الدخول للطلب")
          : !profileReady
            ? tr("Complete your profile", "أكمل ملفك الشخصي")
            : !address
              ? tr("Add delivery location", "أضف موقع التوصيل")
              : payment === "card"
                ? tr("Continue to test payment", "متابعة الدفع التجريبي")
                : tr("Place order", "إرسال الطلب")}
      </button>
      <small className="store-checkout-caption">
        {tr(
          payment === "card"
            ? "TEST payment · no real charge"
            : "Your restaurant confirms the order.",
          payment === "card"
            ? "دفع تجريبي · بدون خصم حقيقي"
            : "سيؤكد المطعم طلبك.",
        )}
      </small>
    </div>
  ) : null;
  return (
    <StoreDialog
      title={tr("Your order", "طلبك")}
      onClose={onClose}
      className="store-checkout-dialog"
      footer={footer}
    >
      <ErrorText error={error || cartError} />
      {!cart.length ? (
        <div className="store-empty">
          <ShoppingBag size={40} />
          <h3>{tr("Your cart is waiting", "سلتك بانتظارك")}</h3>
          <p>
            {tr(
              "Choose a dish from the menu to start.",
              "اختر وجبتك من القائمة للبدء.",
            )}
          </p>
          <button className="store-primary" onClick={onClose}>
            {tr("Back to menu", "العودة للقائمة")}
          </button>
        </div>
      ) : (
        <>
          <button className="store-delivery-card" onClick={onAddress}>
            <MapPin size={22} />
            <span>
              <b>
                {city ? cityName(city) : tr("Choose your city", "اختر مدينتك")}
              </b>
              <small>
                {address?.address ||
                  tr(
                    "Add your delivery address and pin",
                    "أضف عنوانك ونقطة التوصيل",
                  )}
              </small>
            </span>
            <span>{tr("Change", "تغيير")}</span>
          </button>
          <div className="store-cart-lines">
            {cart.map((line, n) => {
              const item = catalog?.items.find((i) => i.id === line.item_id);
              const receipt = quote?.items[n];
              return (
                <article key={line.key}>
                  {item && <img src={itemImage(item)} alt="" />}
                  <div>
                    <h3>
                      {item
                        ? ar
                          ? item.config.ar
                          : item.config.en
                        : tr("Unavailable item", "صنف غير متوفر")}
                    </h3>
                    <p>
                      {receipt?.options
                        .map((o) => (ar ? o.ar : o.en))
                        .join(" · ")}
                    </p>
                    <strong>
                      {receipt
                        ? "SAR " +
                          money(receipt.unit_price * line.quantity, true)
                        : tr("Review availability", "تحقق من التوفر")}
                    </strong>
                    <div className="store-cart-quantity">
                      <button
                        aria-label="Decrease quantity"
                        onClick={() =>
                          setCart(
                            cart.flatMap((l) =>
                              l.key === line.key
                                ? l.quantity > 1
                                  ? [{ ...l, quantity: l.quantity - 1 }]
                                  : []
                                : [l],
                            ),
                          )
                        }
                      >
                        <Minus size={14} />
                      </button>
                      <span>{line.quantity}</span>
                      <button
                        aria-label="Increase quantity"
                        disabled={line.quantity === 20}
                        onClick={() =>
                          setCart(
                            cart.map((l) =>
                              l.key === line.key
                                ? { ...l, quantity: l.quantity + 1 }
                                : l,
                            ),
                          )
                        }
                      >
                        <Plus size={14} />
                      </button>
                      <button
                        className="store-text-button"
                        onClick={() =>
                          setCart(cart.filter((l) => l.key !== line.key))
                        }
                      >
                        {tr("Remove", "إزالة")}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <details className="store-disclosure store-order-note">
            <summary>
              {tr(
                notes ? "Order note added" : "Add an order note",
                notes ? "تمت إضافة ملاحظة" : "أضف ملاحظة للطلب",
              )}
              <small>{tr("Optional", "اختياري")}</small>
              <ChevronDown size={16} />
            </summary>
            <label className="store-label">
              {tr("Order instructions", "تعليمات الطلب")}
              <textarea
                value={notes}
                maxLength={1000}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr(
                  "Anything the restaurant should know?",
                  "هل توجد ملاحظات للمطعم؟",
                )}
              />
            </label>
          </details>
          <details className="store-disclosure store-price-details">
            <summary>
              {tr("Price details", "تفاصيل السعر")}
              <small>{tr("Food + delivery", "الطعام + التوصيل")}</small>
              <ChevronDown size={16} />
            </summary>
            <div className="store-totals">
              <div>
                <span>{tr("Food & extras", "الطعام والإضافات")}</span>
                <b>{quote ? "SAR " + money(quote.total, true) : "—"}</b>
              </div>
              <div>
                <span>{tr("Delivery", "التوصيل")}</span>
                <b>
                  {shop?.delivery_fee !== null &&
                  shop?.delivery_fee !== undefined
                    ? "SAR " + money(shop.delivery_fee, true)
                    : tr("Not set yet", "لم تحدد بعد")}
                </b>
              </div>
              <div className="store-grand-total">
                <span>{tr("Total", "الإجمالي")}</span>
                <b>
                  {quote &&
                  shop?.delivery_fee !== null &&
                  shop?.delivery_fee !== undefined
                    ? "SAR " + money(quote.total + shop.delivery_fee, true)
                    : "—"}
                </b>
              </div>
            </div>
          </details>
          <fieldset className="store-payment-choices">
            <legend>{tr("Payment", "الدفع")}</legend>
            <label>
              <input
                type="radio"
                name="payment"
                value="cash"
                checked={payment === "cash"}
                onChange={() => setPayment("cash")}
              />
              <span>
                <strong>{tr("Cash on delivery", "نقداً عند الاستلام")}</strong>
                <small>{tr("Pay on arrival", "ادفع عند الاستلام")}</small>
              </span>
            </label>
            <label className={!cardEnabled ? "store-payment-unavailable" : ""}>
              <input
                type="radio"
                name="payment"
                value="card"
                checked={payment === "card"}
                disabled={!cardEnabled}
                onChange={() => setPayment("card")}
              />
              <span>
                <strong>
                  {tr("Card payment · TEST", "الدفع بالبطاقة · تجريبي")}
                </strong>
                <small>
                  {!cardLoaded
                    ? tr("Checking availability…", "جارٍ التحقق…")
                    : cardEnabled
                      ? tr("Mada · Visa · Mastercard", "مدى · فيزا · ماستركارد")
                      : tr(
                          "Test payments are being configured.",
                          "جارٍ إعداد الدفع التجريبي.",
                        )}
                </small>
              </span>
            </label>
          </fieldset>
          {payment === "card" && (
            <p className="store-payment-test">
              {tr(
                "Test cards only. No real charge; your branch receives a TEST order.",
                "بطاقات تجريبية فقط. بدون خصم حقيقي، ويصل للفرع طلب تجريبي.",
              )}
            </p>
          )}
          {!shop?.accepting_orders && (
            <p className="store-form-error">
              {tr(
                "Online ordering is not open for this city yet. Please contact the restaurant.",
                "الطلب الإلكتروني غير متاح لهذه المدينة حالياً، يرجى التواصل مع المطعم.",
              )}
            </p>
          )}
        </>
      )}
    </StoreDialog>
  );
}
function customerStage(order: CustomerOrder, ar: boolean) {
  const labels = [
    ["Order placed", "تم إرسال الطلب"],
    ["Confirmed", "تم التأكيد"],
    ["Preparing", "قيد التحضير"],
    ["Food ready", "الطعام جاهز"],
    ["Food collected", "تم استلام الطعام"],
    ["On the way", "في الطريق"],
    ["Delivered", "تم التوصيل"],
  ];
  const index =
    order.status === "delivered"
      ? 6
      : order.status === "out_for_delivery"
        ? 5
        : order.picked_up_at
          ? 4
          : order.kitchen_status === "ready"
            ? 3
            : order.confirmed_at || order.status !== "draft"
              ? 2
              : 0;
  return {
    labels: labels.map((l) => (ar ? l[1] : l[0])),
    index,
    label:
      order.status === "cancelled"
        ? text(
            ar,
            order.restaurant_message ? "Order rejected" : "Cancelled",
            order.restaurant_message ? "تم رفض الطلب" : "ملغي",
          )
        : ar
          ? labels[index][1]
          : labels[index][0],
  };
}
function CustomerOrderView({
  order,
  ar,
}: {
  order: CustomerOrder;
  ar: boolean;
}) {
  const stage = customerStage(order, ar),
    tr = (en: string, a: string) => text(ar, en, a);
  return (
    <div className="store-order-detail">
      <div className="store-receipt-title">
        <span>#{order.reference}</span>
        <h3>{stage.label}</h3>
        <small>
          {cityName(order.city)} ·{" "}
          {riyadhDate(order.created_at, {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </small>
      </div>
      {order.test_order && (
        <div className="store-payment-test" role="note">
          {tr(
            "TEST ORDER · No real money was charged. This order is for testing the branch and driver flow only. No cash is due.",
            "طلب تجريبي · لم يتم خصم أموال حقيقية. هذا الطلب لاختبار الفرع والسائق فقط. لا يوجد مبلغ نقدي مستحق.",
          )}
        </div>
      )}
      {order.status !== "cancelled" && (
        <>
          <div
            className="store-stage-track"
            role="progressbar"
            aria-label={tr("Order progress", "تقدم الطلب")}
            aria-valuemin={0}
            aria-valuemax={6}
            aria-valuenow={stage.index}
            aria-valuetext={stage.label}
          >
            {stage.labels.map((label, index) => (
              <span
                key={label}
                className={index <= stage.index ? "complete" : ""}
                aria-hidden="true"
              />
            ))}
          </div>
          <details className="store-disclosure store-tracking-steps">
            <summary>
              {tr("Delivery steps", "مراحل التوصيل")}
              <small>{stage.index + 1} / 7</small>
              <ChevronDown size={16} />
            </summary>
            <ol className="store-progress">
              {stage.labels.map((label, index) => (
                <li
                  key={label}
                  className={
                    index < stage.index
                      ? "done"
                      : index === stage.index
                        ? "current"
                        : ""
                  }
                  aria-current={index === stage.index ? "step" : undefined}
                >
                  <span>
                    {index < stage.index ? <Check size={15} /> : index + 1}
                  </span>
                  <strong>{label}</strong>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
      {order.status === "cancelled" && order.restaurant_message && (
        <div className="store-restaurant-message" role="status">
          <strong>
            {tr("Message from the restaurant", "رسالة من المطعم")}
          </strong>
          <p>{order.restaurant_message}</p>
          <p>
            {tr(
              "No cash payment is due for this rejected order.",
              "لا يُطلب منك أي دفع نقدي لهذا الطلب المرفوض.",
            )}
          </p>
        </div>
      )}
      {order.status === "draft" && !order.confirmed_at && (
        <p className="store-muted">
          {tr(
            "The restaurant is reviewing your order. This page updates automatically.",
            "المطعم يراجع طلبك، سيتم تحديث هذه الصفحة تلقائياً.",
          )}
        </p>
      )}
      {order.status === "draft" && order.confirmed_at && (
        <p className="store-muted">
          {tr(
            "The restaurant accepted your order and is preparing it. It will publish the delivery request to drivers next.",
            "قبل المطعم طلبك ويقوم بتجهيزه. سيتم نشر طلب التوصيل للسائقين بعد ذلك.",
          )}
        </p>
      )}
      {!["draft", "cancelled", "delivered"].includes(order.status) && (
        <CustomerDeliveryMap order={order} ar={ar} />
      )}
      <details className="store-disclosure store-receipt-details">
        <summary>
          {tr("Order details", "تفاصيل الطلب")}
          <small>
            SAR {money(order.food_total + order.delivery_fee, true)}
          </small>
          <ChevronDown size={16} />
        </summary>
        <div className="store-receipt-items">
          {order.items.map((item, n) => (
            <div key={n}>
              <span>
                <b>
                  {item.quantity} × {ar ? item.name_ar : item.name}
                </b>
                <small>
                  {item.options.map((o) => (ar ? o.ar : o.en)).join(" · ")}
                </small>
              </span>
              <strong>
                SAR {money(item.unit_price * item.quantity, true)}
              </strong>
            </div>
          ))}
        </div>
        <div className="store-delivery-card">
          <MapPin size={19} />
          <span>
            {order.details.address}
            <small>{order.details.notes}</small>
          </span>
        </div>
        <div className="store-totals">
          <div>
            <span>{tr("Food", "الطعام")}</span>
            <b>SAR {money(order.food_total, true)}</b>
          </div>
          <div>
            <span>{tr("Delivery", "التوصيل")}</span>
            <b>SAR {money(order.delivery_fee, true)}</b>
          </div>
          <div className="store-grand-total">
            <span>
              {order.status === "cancelled"
                ? tr("Order total · cancelled", "إجمالي الطلب · ملغي")
                : order.payment === "prepaid"
                  ? tr("Total · paid online", "الإجمالي · مدفوع إلكترونياً")
                  : tr(
                      "Total · cash on delivery",
                      "الإجمالي · نقداً عند الاستلام",
                    )}
            </span>
            <b>SAR {money(order.food_total + order.delivery_fee, true)}</b>
          </div>
        </div>
      </details>
    </div>
  );
}
function CustomerDeliveryMap({
  order,
  ar,
}: {
  order: CustomerOrder;
  ar: boolean;
}) {
  const [data, setData] = useState<CustomerTracking | null>(null),
    [route, setRoute] = useState<RoadRoute | null>(null),
    [error, setError] = useState("");
  const tr = (en: string, a: string) => text(ar, en, a);
  useEffect(() => {
    let disposed = false,
      running = false;
    const refresh = async () => {
      if (running || document.visibilityState === "hidden") return;
      running = true;
      try {
        const result = await storeRequest<CustomerTracking>(
          `/api/store/tracking?order_id=${order.id}`,
        );
        if (!disposed) {
          setData(result);
          setError("");
        }
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      } finally {
        running = false;
      }
    };
    void refresh();
    void storeRequest<{ route: RoadRoute }>("/api/store/maps", {
      action: "route",
      order_id: order.id,
    })
      .then((r) => {
        if (!disposed) setRoute(r.route);
      })
      .catch(() => {});
    const timer = setInterval(() => void refresh(), 5000);
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [order.id]);
  if (!data)
    return (
      <p className="store-muted">
        {error || tr("Loading delivery map…", "جارٍ تحميل خريطة التوصيل…")}
      </p>
    );
  const freshness = trackingFreshness(data.location),
    point =
      data.location && isMapPoint(data.location) && freshness !== "expired"
        ? ({ ...data.location, order_id: order.id } as DriverLocation)
        : null;
  return (
    <section className="store-tracking">
      <h4>
        <Navigation size={18} />
        {tr("Your delivery", "توصيل طلبك")}
      </h4>
      <DeliveryMap
        pickup={data.pickup}
        destination={data.destination}
        route={route}
        driverLocation={point}
        driverStale={freshness !== "live"}
      />
      <p className="store-muted">
        {point
          ? `${tr(freshness === "live" ? "Driver location" : "Last seen", freshness === "live" ? "موقع السائق" : "آخر ظهور")} · ${locationAge(point)} · ±${Math.round(point.accuracy || 0)} m`
          : order.picked_up_at
            ? tr(
                "Waiting for the driver’s next location update.",
                "بانتظار تحديث موقع السائق.",
              )
            : tr(
                "Driver location appears after your food is collected.",
                "يظهر موقع السائق بعد استلام الطعام.",
              )}{" "}
        {error && tr("Updates could not refresh.", "تعذر تحديث الموقع.")}
      </p>
    </section>
  );
}
