"use client";

import { useEffect, useState } from "react";
import { CheckpointCapture } from "./checkpoint-photo";
import { isPhotoStage } from "@/lib/checkpoint-photo";
import {
  Bike,
  Check,
  CheckCheck,
  ChevronDown,
  Clock3,
  CookingPot,
  LoaderCircle,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Phone,
  Radio,
  ShieldCheck,
  Store,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { branchNavigationUrl, navigationUrl } from "@/lib/locations";
import { driverJobs, driverJourney, driverNextStep } from "@/lib/driver-flow";
import { DeliveryProgress } from "./delivery-progress";
import { OrderItemsList } from "./order-items";
import { OrderRouteMap } from "./delivery-map";
import {
  PhoneNotificationSettings,
  usePhoneNotifications,
} from "./phone-notifications";
import {
  DriverTrackingPanel,
  OnlineLocationPrompt,
  useOnlineDriverTracking,
  type DriverTracking,
} from "./driver-tracking";
import {
  money,
  riyadhDate,
  type Branch,
  type Command,
  type Order,
  type Snapshot,
} from "@/lib/types";

type DemoIdentity = { id: string; name: string; role: string };
type Props = {
  data: Snapshot;
  busy: boolean;
  error: string;
  toast: string;
  act: (command: Command, message: string) => Promise<boolean>;
  onDismissToast: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
  identities: DemoIdentity[];
  onSwitchDemo: (id: string) => void;
  notificationTarget?: { id: string | null; at: number } | null;
};

export function DriverWorkspace({
  data,
  busy,
  error,
  toast,
  act,
  onDismissToast,
  onRefresh,
  onSignOut,
  identities,
  onSwitchDemo,
  notificationTarget,
}: Props) {
  const [page, setPage] = useState<"deliveries" | "earnings" | "account">(
    "deliveries",
  );
  const [demoMenu, setDemoMenu] = useState(false);
  const [expandedOffer, setExpandedOffer] = useState<string | null>(null);
  const [completedDelivery, setCompletedDelivery] = useState<Pick<
    Order,
    "reference" | "accepted_earnings" | "test_order"
  > | null>(null);
  const driver = data.drivers.find((d) => d.id === data.user.id);
  const approved = driver?.approval === "approved";
  const { active, offers, history } = driverJobs(data);
  const tracking = useOnlineDriverTracking(data.user.id, approved, onRefresh);
  const notifications = usePhoneNotifications({
    demo: data.mode === "demo",
    active: approved,
    identityKey: data.user.id,
  });
  const [locationPrompt, setLocationPrompt] = useState(false);
  useEffect(() => {
    if (approved && driver?.online) setLocationPrompt(true);
    // Every online session starts with an explicit location choice. Refreshing
    // never silently requests GPS permission.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.user.id, approved]);
  useEffect(() => {
    if (
      approved &&
      driver?.online &&
      notifications.loaded &&
      !notifications.enabled
    )
      setLocationPrompt(true);
  }, [approved, driver?.online, notifications.loaded, notifications.enabled]);
  useEffect(() => {
    if (page !== "deliveries") return;
    if (active)
      document
        .getElementById("driver-active-delivery")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }, [active?.id, page]);
  const today = riyadhDate(new Date(), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const todayEarnings = data.earnings
    .filter(
      (e) =>
        riyadhDate(e.created_at, {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }) === today,
    )
    .reduce((sum, e) => sum + e.amount, 0);
  const go = (next: typeof page) => {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  useEffect(() => {
    if (!notificationTarget) return;
    setPage("deliveries");
    setExpandedOffer(notificationTarget.id);
    setCompletedDelivery(null);
    const timer = setTimeout(() => {
      const target =
        document.getElementById(`driver-offer-${notificationTarget.id}`) ||
        document.getElementById("driver-active-delivery");
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
    return () => clearTimeout(timer);
  }, [notificationTarget]);

  return (
    <div className="driver-app">
      <header className="driver-header">
        <button
          className="driver-brand"
          onClick={() => go("deliveries")}
          aria-label="Rustic driver home"
        >
          <img src="/logo.png" alt="Rustic Grill" />
          <span>DRIVER</span>
        </button>
        <button
          className="driver-profile"
          onClick={() => go("account")}
          aria-label="Open your account"
        >
          <span>{data.user.name.split(" ")[0]}</span>
          <UserRound size={19} />
        </button>
      </header>
      <main className="driver-main">
        {error && (
          <div className="driver-notice error" role="alert">
            <Radio size={20} />
            <div>
              <strong>Connection interrupted</strong>
              <p>
                Your delivery stays assigned. We’ll refresh when you reconnect.
              </p>
              <button onClick={onRefresh}>Try again</button>
            </div>
          </div>
        )}
        {data.mode === "demo" && (
          <div className="driver-demo">
            <span>Demo workspace</span>
            <button onClick={() => setDemoMenu(!demoMenu)}>
              Switch role <ChevronDown size={15} />
            </button>
            {demoMenu && (
              <div className="driver-demo-menu">
                {identities.map((identity) => (
                  <button
                    key={identity.id}
                    onClick={() => {
                      setDemoMenu(false);
                      onSwitchDemo(identity.id);
                    }}
                  >
                    {identity.name}
                    <span>{identity.role}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {page === "deliveries" && (
          <>
            <div className="driver-page-heading">
              <div>
                <span className="driver-eyebrow">
                  HELLO, {data.user.name.split(" ")[0].toUpperCase()}
                </span>
                <h1>{active ? "Current delivery" : "Deliveries"}</h1>
                <p>
                  {active
                    ? "One step at a time."
                    : "Your next delivery starts here."}
                </p>
              </div>
            </div>
            <section
              className={`driver-availability ${driver?.online ? "online" : ""}`}
              aria-label="Your availability"
            >
              <div>
                <span className="availability-icon">
                  <Radio size={21} />
                </span>
                <span>
                  <strong>
                    {!approved
                      ? "Approval required"
                      : driver?.online
                        ? active
                          ? "Online · on a delivery"
                          : "Online · ready for offers"
                        : "You’re offline"}
                  </strong>
                  <small>
                    {!approved
                      ? "Your branch admin will review your account."
                      : active
                        ? "Going offline keeps this delivery assigned."
                        : driver?.online
                          ? "New delivery offers appear below."
                          : "Go online when you’re ready to deliver."}
                  </small>
                </span>
              </div>
              <button
                className={`driver-button ${driver?.online ? "secondary" : "primary"}`}
                disabled={busy || !approved}
                onClick={async () => {
                  if (!driver?.online) {
                    setLocationPrompt(true);
                    return;
                  }
                  if (
                    await act(
                      { action: "availability", online: false },
                      "You’re offline. Your current delivery stays assigned.",
                    )
                  )
                    await tracking.stop();
                }}
              >
                {driver?.online ? "Go offline" : "Go online"}
              </button>
            </section>
            {approved && (driver?.online || tracking.error) && (
              <DriverTrackingPanel
                tracking={tracking}
                onEnable={() => setLocationPrompt(true)}
                compact
              />
            )}
            {!approved && (
              <div className="driver-notice">
                <ShieldCheck size={23} />
                <div>
                  <strong>Account {driver?.approval ?? "pending"}</strong>
                  <p>
                    {driver?.approval === "pending"
                      ? "You can start accepting deliveries once an admin approves your account."
                      : "Contact your branch admin before going online."}
                  </p>
                </div>
              </div>
            )}
            {active ? (
              <ActiveDelivery
                key={active.id + active.status}
                order={active}
                branch={data.branches.find((b) => b.id === active.branch_id)}
                busy={busy}
                act={act}
                tracking={tracking}
                onDelivered={(order) =>
                  setCompletedDelivery({
                    reference: order.reference,
                    accepted_earnings: order.accepted_earnings,
                    test_order: order.test_order,
                  })
                }
              />
            ) : completedDelivery ? (
              <section className="driver-completed" role="status">
                <span className="completed-check">
                  <CheckCheck size={32} />
                </span>
                <p>#{completedDelivery.reference}</p>
                <h2>Delivery complete</h2>
                <p>
                  {completedDelivery.test_order ? (
                    "Test delivery completed. No real wallet credit was created."
                  ) : (
                    <>
                      Nice work. SAR{" "}
                      {money(completedDelivery.accepted_earnings ?? 0, true)}{" "}
                      has been added to your earnings.
                    </>
                  )}
                </p>
                <DeliveryProgress
                  order={{ status: "delivered", kitchen_status: "ready" }}
                />
                <button
                  className="driver-button primary"
                  onClick={() => setCompletedDelivery(null)}
                >
                  Back to deliveries
                </button>
              </section>
            ) : approved && driver?.online ? (
              <section className="driver-offers">
                <div className="driver-section-heading">
                  <h2>Available deliveries</h2>
                  <span>
                    {offers.length} {offers.length === 1 ? "offer" : "offers"}
                  </span>
                </div>
                {offers.length ? (
                  <div className="driver-offer-grid">
                    {offers.map((order) => (
                      <Offer
                        key={order.id}
                        order={order}
                        branch={data.branches.find(
                          (b) => b.id === order.branch_id,
                        )}
                        busy={busy}
                        act={act}
                        expanded={expandedOffer === order.id}
                        onToggle={() =>
                          setExpandedOffer(
                            expandedOffer === order.id ? null : order.id,
                          )
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="driver-empty">
                    <span>
                      <Bike size={35} />
                    </span>
                    <h2>You’re all set.</h2>
                    <p>
                      We’re waiting for a new delivery from your branches.
                      Offers appear here automatically.
                    </p>
                  </div>
                )}
              </section>
            ) : (
              approved && (
                <div className="driver-empty">
                  <span>
                    <Bike size={35} />
                  </span>
                  <h2>A fresh start, whenever you’re ready.</h2>
                  <p>
                    Tap “Go online” to see deliveries from your assigned
                    branches.
                  </p>
                </div>
              )
            )}
            <button
              className="driver-earnings-shortcut"
              onClick={() => go("earnings")}
            >
              <span>
                <Wallet size={20} />
                <span>
                  Today’s earnings
                  <small>
                    {
                      history.filter(
                        (o) =>
                          o.status === "delivered" &&
                          o.completed_at &&
                          riyadhDate(o.completed_at, {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                          }) === today,
                      ).length
                    }{" "}
                    completed deliveries
                  </small>
                </span>
              </span>
              <strong>SAR {money(todayEarnings, true)}</strong>
            </button>
          </>
        )}
        {page === "earnings" && (
          <>
            <div className="driver-page-heading">
              <span className="driver-eyebrow">YOUR WORK, AT A GLANCE</span>
              <h1>Earnings & history</h1>
              <p>Completed deliveries. Clear earnings.</p>
            </div>
            <section className="driver-earnings-total">
              <Wallet size={25} />
              <span>Earned today</span>
              <h2>
                <small>SAR</small> {money(todayEarnings, true)}
              </h2>
              <p>
                {riyadhDate(new Date(), {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}{" "}
                · Saudi time
              </p>
            </section>
            <section className="driver-history">
              <div className="driver-section-heading">
                <h2>Delivery history</h2>
                <span>{history.length} deliveries</span>
              </div>
              {history.length ? (
                history.map((order) => (
                  <div className="driver-history-row" key={order.id}>
                    <span
                      className={`history-check ${order.status === "cancelled" ? "cancelled" : ""}`}
                    >
                      {order.status === "delivered" ? (
                        <CheckCheck size={20} />
                      ) : (
                        <X size={20} />
                      )}
                    </span>
                    <div>
                      <strong>#{order.reference}</strong>
                      <p>
                        {
                          data.branches.find((b) => b.id === order.branch_id)
                            ?.name
                        }{" "}
                        ·{" "}
                        {order.status === "delivered"
                          ? "Delivered"
                          : "Cancelled"}
                      </p>
                      <small>
                        {riyadhDate(order.completed_at ?? order.created_at, {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    </div>
                    <strong>
                      {order.status === "delivered"
                        ? `SAR ${money(order.accepted_earnings ?? 0, true)}`
                        : "—"}
                    </strong>
                  </div>
                ))
              ) : (
                <div className="driver-empty compact">
                  <Package size={30} />
                  <h2>Your first delivery is just ahead.</h2>
                  <p>Completed deliveries and earnings will appear here.</p>
                </div>
              )}
            </section>
          </>
        )}
        {page === "account" && (
          <>
            <div className="driver-page-heading">
              <span className="driver-eyebrow">YOUR RUSTIC WORKSPACE</span>
              <h1>My account</h1>
              <p>Your details and pickup branches.</p>
            </div>
            <section className="driver-account-card">
              <span className="driver-account-avatar">
                <UserRound size={29} />
              </span>
              <h2>{data.user.name}</h2>
              <span className={`driver-approval ${approved ? "approved" : ""}`}>
                {approved
                  ? "Approved driver"
                  : `Account ${driver?.approval ?? "pending"}`}
              </span>
              <dl>
                <div>
                  <dt>Vehicle</dt>
                  <dd>{driver?.vehicle ?? "Not set"}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{driver?.phone ?? "Not set"}</dd>
                </div>
              </dl>
            </section>
            <PhoneNotificationSettings controller={notifications} compact />
            <section className="driver-pickup-branches">
              <h2>Your pickup branches</h2>
              {data.branches
                .filter((branch) => driver?.branch_ids.includes(branch.id))
                .map((branch) => {
                  const href = branchNavigationUrl(branch);
                  return (
                    <div className="driver-account-branch" key={branch.id}>
                      <Store size={23} />
                      <div>
                        <strong>Rustic Grill · {branch.name}</strong>
                        <p>{branch.address}</p>
                      </div>
                      {href && (
                        <a
                          href={href}
                          className="driver-icon-button"
                          aria-label={`Navigate to ${branch.name}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Navigation size={21} />
                        </a>
                      )}
                    </div>
                  );
                })}
              {!data.branches.length && (
                <p>Your branch assignments appear after approval.</p>
              )}
            </section>
            <details className="driver-help">
              <summary>Need help with a delivery?</summary>
              <p>
                Contact your branch manager for order or payment issues. After
                pickup, keep the delivery assigned while the manager helps you
                resolve it.
              </p>
            </details>
            {data.mode === "live" && (
              <button
                className="driver-signout"
                onClick={async () => {
                  await tracking.stop();
                  onSignOut();
                }}
              >
                <LogOut size={18} /> Sign out
              </button>
            )}
          </>
        )}
      </main>
      <OnlineLocationPrompt
        open={locationPrompt}
        tracking={tracking}
        notifications={notifications}
        busy={busy}
        onReady={() => setLocationPrompt(false)}
        onClose={async () => {
          if (
            driver?.online &&
            !(await act(
              { action: "availability", online: false },
              "You're offline. Your delivery stays assigned.",
            ))
          )
            return;
          await tracking.stop();
          setLocationPrompt(false);
        }}
      />
      <nav className="driver-bottom-nav" aria-label="Driver navigation">
        {[
          { id: "deliveries", label: "Deliveries", icon: Bike },
          { id: "earnings", label: "Earnings", icon: Wallet },
          { id: "account", label: "Account", icon: UserRound },
        ].map((item) => (
          <button
            key={item.id}
            aria-current={page === item.id ? "page" : undefined}
            className={page === item.id ? "selected" : ""}
            onClick={() => go(item.id as typeof page)}
          >
            <item.icon size={23} />
            <span>{item.label}</span>
            {item.id === "deliveries" && active && <i />}
          </button>
        ))}
      </nav>
      {toast && (
        <div className="driver-toast" role="status">
          <Check size={18} />
          <span>{toast}</span>
          <button aria-label="Dismiss notification" onClick={onDismissToast}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

type ActionProps = {
  order: Order;
  branch?: Branch;
  busy: boolean;
  act: Props["act"];
};

function Offer({
  order,
  branch,
  busy,
  act,
  expanded,
  onToggle,
}: ActionProps & { expanded: boolean; onToggle: () => void }) {
  const pickup = branchNavigationUrl(branch);
  return (
    <article
      className={`driver-offer ${expanded ? "expanded" : ""}`}
      id={`driver-offer-${order.id}`}
    >
      <button
        className="offer-summary"
        aria-expanded={expanded}
        aria-controls={`offer-details-${order.id}`}
        onClick={onToggle}
      >
        <span className="offer-summary-icon">
          <Store size={22} />
        </span>
        <span className="offer-summary-route">
          <span>
            #{order.reference} · {branch?.name ?? "Restaurant"}
          </span>
          <strong>{order.district}</strong>
          <small>
            {order.test_order && "TEST ORDER · "}
            {order.kitchen_status === "ready"
              ? "Ready for pickup"
              : `Preparing · ${order.prep_minutes} min`}{" "}
            · {order.payment === "cash" ? "Cash" : "Prepaid"}
          </small>
        </span>
        <span className="offer-summary-earning">
          <small>You earn</small>
          <strong>
            SAR{" "}
            {money(
              order.offer_earnings ?? Math.round(order.delivery_fee * 0.8),
              true,
            )}
          </strong>
        </span>
        <ChevronDown
          className="offer-summary-chevron"
          size={20}
          aria-hidden="true"
        />
      </button>
      {expanded && (
        <div className="offer-expanded" id={`offer-details-${order.id}`}>
          <div className="offer-header">
            <span className="offer-order">#{order.reference}</span>
            <span className={`offer-kitchen ${order.kitchen_status}`}>
              <CookingPot size={15} />
              {order.kitchen_status === "ready"
                ? "Ready for pickup"
                : "Preparing"}
            </span>
          </div>
          <div className="offer-route">
            <span>
              <Store size={19} />
              <span>
                Pick up from
                <strong>Rustic Grill · {branch?.name ?? "Restaurant"}</strong>
              </span>
            </span>
            <span>
              <MapPin size={19} />
              <span>
                Deliver to<strong>{order.district}</strong>
              </span>
            </span>
          </div>
          <OrderRouteMap order={order} branch={branch} />
          <div className="offer-payment">
            <div>
              <small>Your earnings</small>
              <strong>
                SAR{" "}
                {money(
                  order.offer_earnings ?? Math.round(order.delivery_fee * 0.8),
                  true,
                )}
              </strong>
            </div>
            <span>
              {order.payment === "cash" ? "Cash on delivery" : "Prepaid"}
            </span>
          </div>
          <p className="offer-privacy">
            <ShieldCheck size={15} />
            Customer details unlock after acceptance.
          </p>
          <div className="offer-actions">
            <button
              className="driver-button secondary"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "decline", order_id: order.id },
                  "Offer skipped for you.",
                )
              }
            >
              Skip
            </button>
            <button
              className="driver-button primary"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "accept", order_id: order.id },
                  "Delivery accepted. Your next step is below.",
                )
              }
            >
              {busy ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <Check size={18} />
              )}
              Accept delivery
            </button>
          </div>
          {pickup && (
            <a
              className="offer-pickup-link"
              href={pickup}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation size={15} />
              View pickup location
            </a>
          )}
        </div>
      )}
    </article>
  );
}

function ActiveDelivery({
  order,
  branch,
  busy,
  act,
  tracking,
  onDelivered,
}: ActionProps & {
  tracking: DriverTracking;
  onDelivered: (order: Order) => void;
}) {
  const [cashConfirmed, setCashConfirmed] = useState(false),
    [reason, setReason] = useState("");
  const [photo, setPhoto] = useState("");
  const next = driverNextStep(order),
    journey = driverJourney(order),
    out = order.status === "out_for_delivery";
  const [routeOpen, setRouteOpen] = useState(out);
  useEffect(() => {
    setRouteOpen(out);
  }, [out]);
  const pickup = branchNavigationUrl(branch);
  const destination = order.details
    ? order.details.latitude !== null && order.details.longitude !== null
      ? navigationUrl(order.details.latitude, order.details.longitude)
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${order.details.address}, ${order.district}, Saudi Arabia`)}`
    : null;
  return (
    <section className="active-delivery" id="driver-active-delivery">
      <div className="active-delivery-header">
        <span>MY DELIVERY</span>
        <strong>#{order.reference}</strong>
        <span className="active-delivery-earning">
          SAR {money(order.accepted_earnings ?? 0, true)}
        </span>
      </div>
      {order.test_order && (
        <div className="driver-test-order">
          <strong>TEST DELIVERY · no real charge</strong>
          <p>Do not collect cash. This test does not credit your wallet.</p>
        </div>
      )}
      <DeliveryProgress order={order} compact />
      <div className="driver-next">
        <span className="driver-next-icon">
          {out || order.picked_up_at ? (
            <Bike size={28} />
          ) : journey.phase === "arrival_pending" ? (
            <ShieldCheck size={28} />
          ) : journey.phase === "waiting_for_food" ? (
            <CookingPot size={28} />
          ) : order.status === "arrived" ? (
            <Package size={28} />
          ) : (
            <Store size={28} />
          )}
        </span>
        <div>
          <h2>{journey.title}</h2>
          <p>{journey.description}</p>
        </div>
      </div>
      <div className="driver-destination">
        <span className="driver-eyebrow">{out ? "DELIVER TO" : "PICKUP"}</span>
        <h3>
          {out
            ? order.district
            : `Rustic Grill · ${branch?.name ?? "Restaurant"}`}
        </h3>
        <p>{out ? order.details?.address : branch?.address}</p>
        {(out ? destination : pickup) && (
          <a
            className="driver-button navigation"
            href={(out ? destination : pickup)!}
            aria-label={out ? "Navigate to customer" : "Navigate to restaurant"}
            target="_blank"
            rel="noreferrer"
          >
            <Navigation size={20} />
            <span>Directions</span>
          </a>
        )}
      </div>
      <details
        className="driver-details driver-route-details"
        open={routeOpen}
        onToggle={(event) => setRouteOpen(event.currentTarget.open)}
      >
        <summary>
          <Navigation size={18} />
          Route map
          <ChevronDown size={17} />
        </summary>
        {routeOpen && (
          <OrderRouteMap
            order={order}
            branch={branch}
            driverLocation={
              tracking.location
                ? { ...tracking.location, order_id: order.id }
                : null
            }
            showTracking
          />
        )}
      </details>
      <details className="driver-details">
        <summary>
          <Package size={18} />
          Order items
          <small>
            {order.items?.reduce((sum, item) => sum + item.quantity, 0) || 0}
          </small>
          <ChevronDown size={17} />
        </summary>
        <OrderItemsList items={order.items} showPrices={false} />
      </details>
      {!out && !order.picked_up_at && (
        <div className={`driver-kitchen ${order.kitchen_status}`}>
          <CookingPot size={19} />
          <strong>
            {order.kitchen_status === "ready"
              ? "Kitchen ready"
              : "Kitchen preparing"}
          </strong>
          <span>
            {order.kitchen_status === "ready"
              ? "Ready to collect"
              : "Updates automatically"}
          </span>
        </div>
      )}
      {order.details && (
        <div className="driver-customer">
          <div>
            <UserRound size={21} />
            <span>
              <strong>{order.details.customer_name}</strong>
              <small>Customer</small>
            </span>
            <a
              href={`tel:${order.details.phone}`}
              className="driver-button secondary"
            >
              <Phone size={18} />
              Call
            </a>
          </div>
          {order.details.notes && <p>{order.details.notes}</p>}
        </div>
      )}
      {!out && !order.picked_up_at ? (
        <details className="driver-release">
          <summary>Unable to pick up this delivery?</summary>
          <p>Release it before pickup so another driver can help.</p>
          <label>
            Reason
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. A vehicle issue"
              maxLength={500}
            />
          </label>
          <button
            className="driver-button secondary"
            disabled={busy || !reason.trim()}
            onClick={() =>
              void act(
                {
                  action: "status",
                  order_id: order.id,
                  status: "awaiting_driver",
                  reason: reason.trim(),
                },
                "Delivery released and reopened for another driver.",
              )
            }
          >
            Release delivery
          </button>
        </details>
      ) : (
        <p className="driver-escalation">
          A problem after pickup? Contact your branch manager. Your delivery
          stays assigned.
        </p>
      )}
      <div className="driver-action-dock">
        {isPhotoStage(next?.status) && (
          <CheckpointCapture
            stage={next.status}
            photo={photo}
            onPhoto={setPhoto}
            busy={busy}
          />
        )}
        {out && (
          <div className={`driver-payment-confirm ${order.payment}`}>
            <Wallet size={22} />
            <div>
              <strong>
                {order.payment === "cash"
                  ? `Collect SAR ${money(order.food_total + order.delivery_fee, true)}`
                  : "Prepaid · no cash to collect"}
              </strong>
              <p>
                {order.payment === "cash"
                  ? "Includes food and delivery fee."
                  : "The customer has already paid for this order."}
              </p>
            </div>
            {order.payment === "cash" && (
              <label>
                <input
                  type="checkbox"
                  checked={cashConfirmed}
                  onChange={(e) => setCashConfirmed(e.target.checked)}
                />
                <span>I collected the full amount.</span>
              </label>
            )}
          </div>
        )}
        <div className="driver-primary-action">
          {next ? (
            <button
              className="driver-button primary"
              disabled={
                busy ||
                (isPhotoStage(next.status) && !photo) ||
                (next.status === "delivered" &&
                  order.payment === "cash" &&
                  !cashConfirmed)
              }
              onClick={async () => {
                const updated = await act(
                  next.action === "pickup"
                    ? { action: "pickup", order_id: order.id }
                    : {
                        action: "status",
                        order_id: order.id,
                        status: next.status,
                        photo: isPhotoStage(next.status) ? photo : undefined,
                        cash_collected: cashConfirmed
                          ? order.food_total + order.delivery_fee
                          : undefined,
                      },
                  next.status === "delivered"
                    ? "Delivery completed. Your earnings have been recorded."
                    : next.action === "pickup"
                      ? "Food collected. Start delivery when you’re ready to leave."
                      : next.status === "arrived"
                        ? "Arrival sent. Your manager will confirm you’re at the restaurant."
                        : "Delivery started. Follow the route to the customer.",
                );
                if (updated && next.status === "delivered") onDelivered(order);
              }}
            >
              {busy ? (
                <LoaderCircle size={21} className="spin" />
              ) : next.status === "delivered" ? (
                <CheckCheck size={21} />
              ) : next.action === "pickup" ? (
                <Package size={21} />
              ) : next.status === "out_for_delivery" ? (
                <Bike size={21} />
              ) : (
                <MapPin size={21} />
              )}{" "}
              {next.label}
            </button>
          ) : (
            <div className="driver-waiting">
              <Clock3 size={20} />
              {journey.phase === "arrival_pending"
                ? "Waiting for your manager to confirm arrival."
                : "Waiting for the kitchen to mark this order ready."}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
