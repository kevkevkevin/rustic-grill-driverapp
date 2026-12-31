"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Activity as ActivityIcon,
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  Bike,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  CookingPot,
  CreditCard,
  Ellipsis,
  FileText,
  LayoutDashboard,
  ListFilter,
  LoaderCircle,
  LogOut,
  MapPin,
  Menu,
  Package,
  Phone,
  Plus,
  Radio,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { CoverageMap } from "./coverage-map";
import { DriverWorkspace } from "./driver-workspace";
import { DeliveryProgress } from "./delivery-progress";
import { CheckpointGallery } from "./checkpoint-photo";
import { deliveryStatusLabel } from "@/lib/driver-flow";
import { AddressPicker } from "./address-picker";
import { StaffDeliveryMap } from "./staff-delivery-map";
import { OnlineDriverMap } from "./online-driver-map";
import { AdminMenu } from "./admin-menu";
import { OrderItemsList } from "./order-items";
import { BranchOrderAlerts } from "./branch-order-alerts";
import {
  PhoneNotifications,
  PhoneNotificationListener,
} from "./phone-notifications";
import { stopPhoneNotifications } from "@/lib/phone-notifications";
import type { MapPoint } from "@/lib/maps";
import { branchNavigationUrl } from "@/lib/locations";
import { getBrowserClient, liveConfigured } from "@/lib/supabase";
import {
  money,
  riyadhDate,
  statusLabel,
  terminal,
  type Command,
  type Driver,
  type NewOrder,
  type Order,
  type OrderStatus,
  type Snapshot,
} from "@/lib/types";

type Page =
  | "overview"
  | "orders"
  | "drivers"
  | "reports"
  | "branches"
  | "activity"
  | "settings"
  | "menu";
// Menu management is an admin-only destination.
const identities = [
  {
    id: "20000000-0000-4000-8000-000000000002",
    name: "Sara Ahmed",
    role: "Admin",
  },
  {
    id: "20000000-0000-4000-8000-000000000001",
    name: "Omar Al Rashid",
    role: "Manager",
  },
  {
    id: "30000000-0000-4000-8000-000000000001",
    name: "Faisal Al Qahtani",
    role: "Driver",
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    name: "Abdullah Ali",
    role: "Driver",
  },
];
const initials = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((n) => n[0])
    .join("");
const elapsed = (date: string) => {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(date).getTime()) / 60000),
  );
  return minutes < 1
    ? "Just now"
    : minutes < 60
      ? `${minutes} min ago`
      : `${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
};
const nav = [
  { id: "overview", label: "Home", icon: LayoutDashboard },
  { id: "orders", label: "Orders", icon: ShoppingBag },
  { id: "drivers", label: "Drivers", icon: Bike },
  { id: "branches", label: "Branches", icon: Building2 },
  { id: "menu", label: "Menu", icon: ShoppingBag },
  { id: "reports", label: "Reports", icon: ChartNoAxesCombined },
] as const;
const titles: Record<Page, string> = {
  overview: "Delivery overview",
  orders: "Orders",
  drivers: "Drivers",
  reports: "Earnings & reports",
  branches: "Our branches",
  activity: "Activity log",
  settings: "Workspace settings",
  menu: "Menu management",
};

export function Workspace() {
  const router = useRouter();
  const [data, setData] = useState<Snapshot | null>(null),
    [page, setPage] = useState<Page>("orders"),
    [demoUser, setDemoUser] = useState(identities[0].id);
  const [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [authNeeded, setAuthNeeded] = useState(false);
  const [branch, setBranch] = useState("all"),
    [driverFilter, setDriverFilter] = useState("all"),
    [tab, setTab] = useState("active"),
    [search, setSearch] = useState(""),
    [period, setPeriod] = useState("today"),
    [paymentFilter, setPaymentFilter] = useState("all");
  const [orderModal, setOrderModal] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [notifications, setNotifications] = useState(false),
    [help, setHelp] = useState(false),
    [mobileNav, setMobileNav] = useState(false),
    [profileMenu, setProfileMenu] = useState(false),
    [filters, setFilters] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentRequest = useRef(0);
  const roleLanding = useRef("");
  const [notificationTarget, setNotificationTarget] = useState<{
    id: string | null;
    at: number;
  } | null>(null);
  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);
  const headers = useCallback(async () => {
    const client = getBrowserClient();
    const session = client
      ? (await client.auth.getSession()).data.session
      : null;
    return {
      "Content-Type": "application/json",
      ...(session
        ? { Authorization: `Bearer ${session.access_token}` }
        : { "x-demo-user": demoUser }),
    };
  }, [demoUser]);
  const refresh = useCallback(async () => {
    const request = ++currentRequest.current;
    try {
      const response = await fetch("/api/workspace", {
        headers: await headers(),
        cache: "no-store",
      });
      const result = await response.json();
      if (request !== currentRequest.current) return;
      if (
        response.status === 401 ||
        result.error === "Your account is inactive or has not been provisioned."
      ) {
        setAuthNeeded(true);
        setData(null);
        setError(
          response.status === 401
            ? ""
            : "This account does not have staff access. Use your staff account or return to the customer site.",
        );
        if (window.location.pathname !== "/login")
          router.replace("/login" + window.location.search, { scroll: false });
        return;
      }
      if (!response.ok) throw new Error(result.error);
      const dashboard = {
        admin: "/admin",
        manager: "/manager",
        driver: "/driver",
      }[result.user.role as "admin" | "manager" | "driver"];
      if (!dashboard)
        throw new Error("This account does not have staff access.");
      if (window.location.pathname !== dashboard)
        router.replace(dashboard + window.location.search, { scroll: false });
      if (roleLanding.current !== result.user.id) {
        roleLanding.current = result.user.id;
        setPage(result.user.role === "admin" ? "overview" : "orders");
      }
      setData(result);
      setAuthNeeded(false);
      setError("");
    } catch (e) {
      if (request === currentRequest.current)
        setError(
          e instanceof Error ? e.message : "Could not refresh the workspace.",
        );
    } finally {
      setLoading(false);
    }
  }, [headers, router]);
  useEffect(() => {
    const saved =
      sessionStorage.getItem("rustic-demo-user") ||
      localStorage.getItem("rustic-demo-user");
    if (saved && identities.some((u) => u.id === saved)) {
      sessionStorage.setItem("rustic-demo-user", saved);
      setDemoUser(saved);
    } else sessionStorage.setItem("rustic-demo-user", identities[0].id);
  }, []);
  useEffect(() => {
    setLoading(true);
    setSelected(null);
    setBranch("all");
    void refresh();
    const timer = setInterval(() => void refresh(), 7000);
    const reconnect = () => void refresh();
    window.addEventListener("online", reconnect);
    window.addEventListener("focus", reconnect);
    const client = getBrowserClient();
    const channel = client
      ?.channel("rustic-dispatch")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        reconnect,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "drivers" },
        reconnect,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") reconnect();
      });
    const auth = client?.auth.onAuthStateChange(() => {
      setTimeout(reconnect, 0);
    });
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("focus", reconnect);
      if (channel) void client?.removeChannel(channel);
      auth?.data.subscription.unsubscribe();
    };
  }, [refresh]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOrderModal(false);
        setSelected(null);
        setNotifications(false);
        setHelp(false);
        setProfileMenu(false);
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const act = async (cmd: Command, message: string) => {
    setBusy(true);
    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify(cmd),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      await refresh();
      notify(message);
      return true;
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "This action could not be completed.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  };
  const changeUser = (id: string) => {
    setDemoUser(id);
    localStorage.setItem("rustic-demo-user", id);
    sessionStorage.setItem("rustic-demo-user", id);
    setData(null);
    setPage("orders");
    setProfileMenu(false);
  };
  const go = (target: Page) => {
    setPage(target);
    setMobileNav(false);
    setSearch("");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openPhoneAlert = (id: string | null) => {
    if (orderModal) {
      notify(
        "Delivery update received. Finish or close this form, then check Orders.",
      );
      void refresh();
      return;
    }
    setProfileMenu(false);
    setMobileNav(false);
    setPage("orders");
    setNotificationTarget({ id, at: Date.now() });
    if (data?.user.role !== "driver" && id) setSelected(id);
    void refresh();
  };
  const signOut = async () => {
    try {
      await stopPhoneNotifications();
    } catch {
      /* Browser revocation is also available in device settings. */
    }
    await getBrowserClient()?.auth.signOut({ scope: "local" });
    setData(null);
    setProfileMenu(false);
    setAuthNeeded(true);
    setError("");
    router.replace("/login", { scroll: false });
  };
  if (authNeeded)
    return (
      <Login
        accessError={error}
        onAttempt={() => setError("")}
        onSuccess={() => void refresh()}
      />
    );
  if (!data)
    return (
      <div className="boot">
        <img src="/logo.png" alt="Rustic Grill" />
        <span>{error || "Getting the grill going…"}</span>
        {error ? (
          <button className="btn primary" onClick={() => void refresh()}>
            Try again
          </button>
        ) : (
          <LoaderCircle className="spin" size={20} />
        )}
      </div>
    );
  const isDriver = data.user.role === "driver",
    isAdmin = data.user.role === "admin";
  const myDriver = data.drivers.find((d) => d.id === data.user.id);
  if (isDriver)
    return (
      <>
        <PhoneNotificationListener onOpen={openPhoneAlert} />
        <DriverWorkspace
          data={data}
          busy={busy}
          error={error}
          toast={toast}
          act={act}
          onDismissToast={() => setToast("")}
          onRefresh={() => void refresh()}
          onSignOut={() => void signOut()}
          notificationTarget={notificationTarget}
          identities={identities}
          onSwitchDemo={changeUser}
        />
      </>
    );
  const branchOrders = data.orders.filter(
    (o) => branch === "all" || o.branch_id === branch,
  );
  const today = riyadhDate(new Date(), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const orders = branchOrders.filter(
    (o) =>
      (o.status === "draft" && !!o.customer_order) ||
      (period === "week"
        ? new Date(o.created_at).getTime() > Date.now() - 7 * 86400000
        : riyadhDate(o.created_at, {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }) === today),
  );
  const active = orders.filter(
      (o) => !terminal(o.status) && o.status !== "draft",
    ),
    delivered = orders.filter((o) => o.status === "delivered");
  const financialDelivered = delivered.filter((o) => !o.test_order);
  const fleet = data.drivers.filter(
    (d) => branch === "all" || d.branch_ids.includes(branch),
  );
  const available = fleet.filter(
      (d) => d.approval === "approved" && d.online && !d.busy,
    ),
    approved = fleet.filter((d) => d.approval === "approved");
  const pendingDrivers = fleet.filter((d) => d.approval === "pending");
  const visibleDrivers = fleet.filter(
    (d) =>
      driverFilter === "all" ||
      (driverFilter === "available" &&
        d.approval === "approved" &&
        d.online &&
        !d.busy) ||
      (driverFilter === "pending" && d.approval === "pending"),
  );
  const sales = financialDelivered.reduce((s, o) => s + o.food_total, 0),
    earnings = data.earnings.filter((e) =>
      orders.some((o) => o.id === e.order_id),
    );
  const filtered = orders
    .filter(
      (o) =>
        tab === "all" ||
        (tab === "active" && active.includes(o)) ||
        (tab === "awaiting_driver" && o.status === "awaiting_driver") ||
        (tab === "arrivals" &&
          o.status === "arrived" &&
          !o.arrival_confirmed_at) ||
        (tab === "delivered" && o.status === "delivered") ||
        (tab === "online" &&
          o.status === "draft" &&
          !!o.customer_order &&
          !o.customer_confirmed_at) ||
        (tab === "accepted" &&
          o.status === "draft" &&
          !!o.customer_order &&
          !!o.customer_confirmed_at) ||
        (tab === "draft" && o.status === "draft"),
    )
    .filter((o) => paymentFilter === "all" || o.payment === paymentFilter)
    .filter((o) =>
      `${o.reference} ${o.details?.customer_name ?? ""} ${o.district} ${data.branches.find((b) => b.id === o.branch_id)?.name ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
  const selectedOrder = data.orders.find((o) => o.id === selected);
  const branchName = (id: string) =>
    data.branches.find((b) => b.id === id)?.name ?? "Branch";
  const exportCSV = () => {
    const escape = (value: unknown) =>
      `"${String(value ?? "")
        .replace(/^[=+@-]/, "'$&")
        .replaceAll('"', '""')}"`;
    const rows = isDriver
      ? [
          ["Order", "Branch", "Status", "Earnings SAR"],
          ...orders
            .filter((o) => o.driver_id === data.user.id && !o.test_order)
            .map((o) => [
              o.reference,
              branchName(o.branch_id),
              statusLabel[o.status],
              o.accepted_earnings === null
                ? ""
                : money(o.accepted_earnings, true),
            ]),
        ]
      : [
          [
            "Order",
            "Branch",
            "District",
            "Status",
            "Payment",
            "Food SAR",
            "Delivery SAR",
            "Driver earnings SAR",
            "Cash collected SAR",
          ],
          ...orders
            .filter((o) => !o.test_order)
            .map((o) => [
              o.reference,
              branchName(o.branch_id),
              o.district,
              statusLabel[o.status],
              o.payment,
              money(o.food_total, true),
              money(o.delivery_fee, true),
              o.accepted_earnings === null
                ? ""
                : money(o.accepted_earnings, true),
              o.cash_collected === null ? "" : money(o.cash_collected, true),
            ]),
        ];
    const url = URL.createObjectURL(
      new Blob(
        ["\uFEFF" + rows.map((r) => r.map(escape).join(",")).join("\r\n")],
        { type: "text/csv;charset=utf-8;" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `rustic-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Your report has been exported.");
  };

  return (
    <div className={`app-shell simplified-workspace page-${page}`}>
      <PhoneNotificationListener onOpen={openPhoneAlert} />
      {mobileNav && (
        <div className="nav-backdrop" onClick={() => setMobileNav(false)} />
      )}
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <button
          className="sidebar-close"
          aria-label="Close navigation"
          onClick={() => setMobileNav(false)}
        >
          <X size={21} />
        </button>
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            go(isAdmin ? "overview" : "orders");
          }}
          aria-label="Rustic Dispatch home"
        >
          <img src="/logo.png" alt="Rustic Grill" />
          <span>DELIVERY WORKSPACE</span>
        </a>
        <div className="workspace-switch">
          <span className="workspace-icon">
            <Store size={19} />
          </span>
          <span>
            <strong>Rustic Grill</strong>
            <small>
              {isDriver
                ? "Driver workspace"
                : isAdmin
                  ? "Admin workspace"
                  : "Manager workspace"}
            </small>
          </span>
          <ChevronDown size={15} />
        </div>
        <div className="nav-label">{isAdmin ? "ADMIN" : "MANAGER"}</div>
        <nav aria-label="Main navigation">
          {nav
            .filter(
              (n) =>
                isAdmin || !["overview", "branches", "menu"].includes(n.id),
            )
            .map((n) => (
              <button
                key={n.id}
                className={`nav-item ${page === n.id ? "active" : ""}`}
                onClick={() => {
                  go(n.id);
                  if (n.id === "orders") setTab("active");
                }}
              >
                <n.icon size={19} />
                <span>
                  {isDriver && n.id === "orders" ? "Delivery offers" : n.label}
                </span>
                {n.id === "orders" && active.length > 0 && (
                  <span className="nav-count">{active.length}</span>
                )}
                {n.id === "drivers" && pendingDrivers.length > 0 && isAdmin && (
                  <span className="tiny-dot" />
                )}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="help-button" onClick={() => setHelp(true)}>
            <CircleHelp size={18} /> Quick guide
          </button>
          <div className="sidebar-footer">
            <span className="system-dot" />
            {data.mode === "demo" ? "Demo workspace" : "Connected workspace"}
            <span>v1.0</span>
          </div>
        </div>
      </aside>
      <nav className="staff-mobile-nav" aria-label="Quick navigation">
        {nav
          .filter((n) => ["orders", "drivers", "reports"].includes(n.id))
          .map((n) => (
            <button
              key={n.id}
              className={page === n.id ? "selected" : ""}
              aria-current={page === n.id ? "page" : undefined}
              onClick={() => go(n.id)}
            >
              <n.icon size={21} />
              <span>{n.label}</span>
            </button>
          ))}
      </nav>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={21} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>
              {page === "overview"
                ? "Overview"
                : page === "reports"
                  ? "Earnings & reports"
                  : page[0].toUpperCase() + page.slice(1)}
            </strong>
          </div>
          <div className="topbar-right">
            <span className="riyadh">
              <MapPin size={14} />{" "}
              {branch === "all"
                ? data.branches.map((b) => b.name).join(" · ")
                : data.branches.find((b) => b.id === branch)?.name}
            </span>
            <div className="top-divider" />
            <button
              className="notification-button icon-button"
              aria-label="View recent activity"
              onClick={() => setNotifications(true)}
            >
              <Bell size={20} />
              {data.activity.length > 0 && <span />}
            </button>
            <div className="profile-wrap">
              <button
                className="profile-button"
                aria-label="Open account menu"
                onClick={() => setProfileMenu(!profileMenu)}
                aria-expanded={profileMenu}
              >
                <span className="avatar user-avatar">
                  {initials(data.user.name)}
                </span>
                <span className="profile-text">
                  <strong>{data.user.name}</strong>
                  <small>
                    {isAdmin
                      ? "Administrator"
                      : isDriver
                        ? "Delivery partner"
                        : "Branch manager"}
                  </small>
                </span>
                <ChevronDown size={14} />
              </button>
              {profileMenu && (
                <div className="profile-menu">
                  <strong>
                    {data.mode === "demo"
                      ? "Explore the demo as"
                      : "Your account"}
                  </strong>
                  <button
                    onClick={() => {
                      go("settings");
                      setProfileMenu(false);
                    }}
                  >
                    <Settings2 size={17} />
                    My account
                  </button>
                  <button
                    onClick={() => {
                      go("activity");
                      setProfileMenu(false);
                    }}
                  >
                    <ActivityIcon size={17} />
                    Activity log
                  </button>
                  {data.mode === "demo" ? (
                    identities.map((u) => (
                      <button key={u.id} onClick={() => changeUser(u.id)}>
                        <span className="avatar small">{initials(u.name)}</span>
                        <span>
                          {u.name}
                          <small>{u.role}</small>
                        </span>
                        {demoUser === u.id && <Check size={16} />}
                      </button>
                    ))
                  ) : (
                    <button onClick={() => void signOut()}>
                      <LogOut size={16} /> Sign out
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>
        <main>
          <BranchOrderAlerts
            key={data.user.id}
            userId={data.user.id}
            orders={data.orders}
            onReview={() => {
              setPage("orders");
              setTab("online");
              setBranch("all");
              setSearch("");
            }}
          />
          {error && (
            <div className="connection-banner">
              <Radio size={16} />
              {error} Your delivery stays assigned. Retrying automatically.
              <button onClick={() => void refresh()}>Reconnect</button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {isDriver
                  ? "YOUR DELIVERY WORKSPACE"
                  : riyadhDate(new Date(), {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    }).toUpperCase()}
              </div>
              <h1>
                {isDriver && page === "overview"
                  ? `Let’s get moving, ${data.user.name.split(" ")[0]}.`
                  : titles[page]}
              </h1>
              <p>
                {page === "overview"
                  ? isDriver
                    ? "Good food is waiting. Your next delivery starts here."
                    : "Your orders, drivers, and branches at a glance."
                  : page === "orders"
                    ? "Create an order, find a driver, and follow the delivery."
                    : page === "drivers"
                      ? "Your delivery team, ready for the road."
                      : page === "reports"
                        ? "Track completed deliveries and the numbers that matter."
                        : page === "branches"
                          ? "Local kitchens. One connected workspace."
                          : page === "menu"
                            ? "Manage your menu, city availability, photos and online ordering."
                            : page === "activity"
                              ? "A shared record of who changed what, and when."
                              : "Your account, brand, and connection details."}
              </p>
            </div>
            <div className="heading-actions">
              {!isDriver && data.branches.length > 1 && (
                <label className="select-control branch-select">
                  <Building2 size={16} />
                  <select
                    aria-label="Filter by branch"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                  >
                    <option value="all">All branches</option>
                    {data.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </label>
              )}
              {isDriver ? (
                <button
                  className={`btn ${myDriver?.online ? "online-button" : "primary"}`}
                  disabled={busy || myDriver?.approval !== "approved"}
                  onClick={() =>
                    void act(
                      { action: "availability", online: !myDriver?.online },
                      myDriver?.online
                        ? "You’re offline. Your active delivery stays assigned."
                        : "You’re online and ready for offers.",
                    )
                  }
                >
                  <Radio size={17} />
                  {myDriver?.online ? "You’re online" : "Go online"}
                  <span className="toggle">
                    <i />
                  </span>
                </button>
              ) : (
                (page === "overview" || page === "orders") && (
                  <button
                    className="btn primary"
                    onClick={() => setOrderModal(true)}
                  >
                    <Plus size={18} /> New order
                  </button>
                )
              )}
            </div>
          </div>
          {loading && <div className="refresh-line" />}
          {data.mode === "demo" && (
            <div className="demo-banner">
              <span>
                <span className="demo-tag">DEMO</span> A taste of Rustic
                Dispatch. All orders and people here are fictional.
              </span>
              <button
                onClick={() => {
                  setProfileMenu(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                Switch role <Users size={14} />
              </button>
            </div>
          )}
          {isDriver && myDriver?.approval !== "approved" && (
            <div className="connection-banner">
              Your account is {myDriver?.approval ?? "pending"}. An admin must
              approve it before you can accept deliveries.
            </div>
          )}
          {(page === "overview" || page === "reports") && (
            <>
              <div className="section-intro">
                <span>
                  {page === "reports"
                    ? "EARNINGS AT A GLANCE"
                    : "THE DAY AT A GLANCE"}
                </span>
                <label className="period-select">
                  <CalendarDays size={14} />
                  <select
                    aria-label="Reporting period"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value)}
                  >
                    <option value="today">Today</option>
                    <option value="week">Last 7 days</option>
                  </select>
                  <ChevronDown size={13} />
                </label>
              </div>
              <div className="stats-grid">
                <Stat
                  label={isDriver ? "Your deliveries" : "Total orders"}
                  value={
                    orders.filter(
                      (o) =>
                        o.status !== "draft" &&
                        (!isDriver || o.driver_id === data.user.id),
                    ).length
                  }
                  icon={<ShoppingBag size={19} />}
                  footer={
                    <>
                      <span className="stat-neutral">
                        {delivered.length} completed
                      </span>
                      <span>this {period === "today" ? "day" : "week"}</span>
                    </>
                  }
                />
                <Stat
                  label={isDriver ? "Active delivery" : "Active deliveries"}
                  value={
                    isDriver
                      ? active.filter((o) => o.driver_id === data.user.id)
                          .length
                      : active.length
                  }
                  icon={<Truck size={20} />}
                  accent="red"
                  footer={
                    <>
                      <span className="mini-dot amber" />
                      <span>
                        {
                          orders.filter((o) => o.status === "awaiting_driver")
                            .length
                        }{" "}
                        awaiting a driver
                      </span>
                    </>
                  }
                />
                <Stat
                  label={
                    isDriver ? "Completed deliveries" : "Available drivers"
                  }
                  value={isDriver ? delivered.length : available.length}
                  icon={
                    isDriver ? <CheckCheck size={20} /> : <Bike size={20} />
                  }
                  accent="green"
                  footer={
                    <>
                      <span className="mini-dot green" />
                      <span>
                        {isDriver
                          ? "Delivered with care"
                          : `${approved.filter((d) => d.online).length} online · ${approved.length} approved drivers`}
                      </span>
                    </>
                  }
                />
                {page === "reports" && (
                  <Stat
                    label={isDriver ? "Your earnings" : "Food sales"}
                    value={
                      <>
                        <small className="currency">SAR</small>{" "}
                        {money(
                          isDriver
                            ? earnings.reduce((s, e) => s + e.amount, 0)
                            : sales,
                        )}
                      </>
                    }
                    icon={<Wallet size={19} />}
                    footer={
                      <>
                        <span className="stat-neutral">
                          <Check size={12} /> Completed orders
                        </span>
                        <span>only</span>
                      </>
                    }
                  />
                )}
              </div>
            </>
          )}
          {(page === "overview" || page === "orders") && (
            <div
              className={`dashboard-grid ${page === "orders" ? "orders-page" : ""}`}
            >
              <div className="dashboard-main">
                {isDriver && (
                  <div className="driver-welcome">
                    <span className="driver-welcome-icon">
                      <ShieldCheck size={25} />
                    </span>
                    <div>
                      <strong>
                        {myDriver?.busy
                          ? "You have a delivery in progress"
                          : myDriver?.online
                            ? "You’re ready for your next delivery"
                            : "Your next delivery is a switch away"}
                      </strong>
                      <p>
                        {myDriver?.busy
                          ? "Customer details are available in your assigned order."
                          : "Only you see customer details after successfully accepting an offer."}
                      </p>
                    </div>
                  </div>
                )}
                <section className="panel orders-panel">
                  <div className="panel-header">
                    <div className="panel-title">
                      <h2>
                        {isDriver ? "Deliveries & offers" : "Live orders"}
                      </h2>
                      <span className="live-pill">
                        <span />{" "}
                        {data.mode === "live" ? "Live updates" : "Demo updates"}
                      </span>
                    </div>
                    <button className="text-button" onClick={exportCSV}>
                      <ArrowDownToLine size={15} />
                      <span>Export</span>
                    </button>
                  </div>
                  <div
                    className="order-tabs"
                    role="tablist"
                    aria-label="Order status"
                  >
                    {[
                      { id: "active", label: "Active", count: active.length },
                      {
                        id: "online",
                        label: "New online",
                        count: orders.filter(
                          (o) =>
                            o.status === "draft" &&
                            o.customer_order &&
                            !o.customer_confirmed_at,
                        ).length,
                      },
                      {
                        id: "accepted",
                        label: "Accepted",
                        count: orders.filter(
                          (o) =>
                            o.status === "draft" &&
                            o.customer_order &&
                            o.customer_confirmed_at,
                        ).length,
                      },
                      {
                        id: "awaiting_driver",
                        label: "Awaiting driver",
                        count: orders.filter(
                          (o) => o.status === "awaiting_driver",
                        ).length,
                      },
                      {
                        id: "arrivals",
                        label: "Confirm arrivals",
                        count: orders.filter(
                          (o) =>
                            o.status === "arrived" && !o.arrival_confirmed_at,
                        ).length,
                      },
                      {
                        id: "delivered",
                        label: "Delivered",
                        count: delivered.length,
                      },
                      { id: "all", label: "All orders", count: orders.length },
                    ].map((t) => (
                      <button
                        key={t.id}
                        role="tab"
                        aria-selected={tab === t.id}
                        className={tab === t.id ? "selected" : ""}
                        onClick={() => setTab(t.id)}
                      >
                        {t.label}
                        <span>{t.count}</span>
                      </button>
                    ))}
                  </div>
                  <div className="table-toolbar">
                    <label className="search-input">
                      <Search size={17} />
                      <input
                        placeholder="Search order, customer or area…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        aria-label="Search orders"
                      />
                      {search && (
                        <button
                          aria-label="Clear search"
                          onClick={() => setSearch("")}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </label>
                    <button
                      className={`btn filter-button ${filters ? "selected" : ""}`}
                      onClick={() => setFilters(!filters)}
                    >
                      <ListFilter size={16} />
                      <span>Filters</span>
                      {paymentFilter !== "all" && (
                        <span className="filter-count">1</span>
                      )}
                    </button>
                  </div>
                  {filters && (
                    <div className="filter-row">
                      <label>
                        Payment
                        <select
                          value={paymentFilter}
                          onChange={(e) => setPaymentFilter(e.target.value)}
                        >
                          <option value="all">All payments</option>
                          <option value="cash">Cash on delivery</option>
                          <option value="prepaid">Prepaid</option>
                        </select>
                      </label>
                      <button
                        className="text-button"
                        onClick={() => {
                          setPaymentFilter("all");
                          setSearch("");
                        }}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                  <div className="table-scroll">
                    <table className="orders-table">
                      <thead>
                        <tr>
                          <th>ORDER / CUSTOMER</th>
                          <th>DELIVERY</th>
                          <th>STATUS</th>
                          <th>{isDriver ? "EARNINGS" : "AMOUNT"}</th>
                          <th aria-label="Open order" />
                        </tr>
                      </thead>
                      <tbody>
                        {filtered
                          .slice(0, page === "overview" ? 6 : 100)
                          .map((o) => (
                            <tr
                              key={o.id}
                              onClick={() => setSelected(o.id)}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") setSelected(o.id);
                              }}
                              aria-label={`Open order ${o.reference}`}
                            >
                              <td>
                                <div className="order-cell">
                                  <span
                                    className={`order-icon ${o.status === "awaiting_driver" ? "warm" : ""}`}
                                  >
                                    <ShoppingBag size={18} />
                                  </span>
                                  <span>
                                    <strong>#{o.reference}</strong>
                                    <small>
                                      {o.details?.customer_name ??
                                        (o.driver_id === data.user.id
                                          ? "Completed delivery"
                                          : "Customer details protected")}
                                    </small>
                                  </span>
                                </div>
                              </td>
                              <td>
                                <div className="destination-cell">
                                  <strong>
                                    <MapPin size={12} />
                                    {o.district}
                                  </strong>
                                  <small>From {branchName(o.branch_id)}</small>
                                </div>
                              </td>
                              <td>
                                <Status order={o} />
                                <small className="order-time">
                                  {elapsed(o.created_at)}
                                </small>
                              </td>
                              <td>
                                <strong className="amount">
                                  <small>SAR</small>{" "}
                                  {money(
                                    isDriver
                                      ? (o.accepted_earnings ??
                                          o.offer_earnings ??
                                          Math.round(o.delivery_fee * 0.8))
                                      : o.food_total + o.delivery_fee,
                                  )}
                                </strong>
                                <small className="payment-label">
                                  {o.payment === "cash"
                                    ? "Cash on delivery"
                                    : "Prepaid"}
                                </small>
                              </td>
                              <td>
                                <button
                                  className="row-action"
                                  aria-label={`View ${o.reference}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelected(o.id);
                                  }}
                                >
                                  <ChevronRight size={17} />
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {filtered.length === 0 && (
                      <Empty
                        icon={<ShoppingBag size={25} />}
                        title="All clear here."
                        text={
                          isDriver && !myDriver?.online
                            ? "Go online to see available delivery offers."
                            : "No orders match these filters. Try another view."
                        }
                      />
                    )}
                  </div>
                  <div className="table-footer">
                    <span>
                      Showing{" "}
                      {Math.min(filtered.length, page === "overview" ? 6 : 100)}{" "}
                      of {filtered.length} orders
                    </span>
                    {page === "overview" ? (
                      <button
                        className="text-button"
                        onClick={() => go("orders")}
                      >
                        View all orders <ChevronRight size={14} />
                      </button>
                    ) : (
                      <span className="table-note">
                        Times shown in Saudi time
                      </span>
                    )}
                  </div>
                </section>
              </div>
              {page === "overview" && (
                <aside className="dashboard-aside">
                  {!isDriver && (
                    <section className="panel fleet-panel">
                      <div className="panel-header">
                        <div className="panel-title">
                          <h2>Driver fleet</h2>
                          <span className="subtle-count">
                            {approved.length}
                          </span>
                        </div>
                        <button
                          className="icon-button"
                          aria-label="Manage driver fleet"
                          onClick={() => go("drivers")}
                        >
                          <Ellipsis size={19} />
                        </button>
                      </div>
                      <div className="fleet-summary">
                        <span>
                          <i className="mini-dot green" />
                          {available.length} available
                        </span>
                        <span>
                          <i className="mini-dot amber" />
                          {approved.filter((d) => d.busy).length} on delivery
                        </span>
                      </div>
                      <div className="fleet-list">
                        {approved
                          .slice(0, 4)
                          .sort((a, b) => Number(a.busy) - Number(b.busy))
                          .map((d, i) => (
                            <div className="fleet-driver" key={d.id}>
                              <span
                                className={`avatar driver-avatar tone-${i % 4}`}
                              >
                                {initials(d.name)}
                                <i className={d.busy ? "amber" : "green"} />
                              </span>
                              <div>
                                <strong>{d.name}</strong>
                                <small>
                                  <Bike size={11} />
                                  {d.vehicle}
                                </small>
                              </div>
                              <span
                                className={`driver-status ${!d.online ? "offline" : d.busy ? "busy" : "available"}`}
                              >
                                {!d.online
                                  ? "Offline"
                                  : d.busy
                                    ? "On delivery"
                                    : "Available"}
                              </span>
                            </div>
                          ))}
                      </div>
                      <button
                        className="fleet-view"
                        onClick={() => go("drivers")}
                      >
                        View all drivers <ChevronRight size={14} />
                      </button>
                    </section>
                  )}
                  <section className="panel coverage-panel">
                    <div className="panel-header">
                      <h2>Pickup branches</h2>
                    </div>
                    <CoverageMap branches={data.branches} />
                    <div className="coverage-footer">
                      <span className="coverage-store">
                        <Store size={16} />
                        <strong>{data.branches.length} branches</strong>
                      </span>
                      <span>One neighborhood at a time.</span>
                    </div>
                  </section>
                </aside>
              )}
            </div>
          )}

          {page === "menu" && isAdmin && <AdminMenu />}
          {page === "drivers" && (
            <>
              <OnlineDriverMap drivers={fleet} branches={data.branches} />
              <div className="page-summary">
                <span>
                  <strong>{approved.length}</strong> approved drivers
                </span>
                <span className="green-text">
                  <strong>{available.length}</strong> available now
                </span>
                {isAdmin && (
                  <span>
                    <strong>{pendingDrivers.length}</strong> awaiting approval
                  </span>
                )}
              </div>
              <div
                className="staff-driver-filters"
                role="group"
                aria-label="Filter drivers"
              >
                <button
                  className={driverFilter === "all" ? "selected" : ""}
                  onClick={() => setDriverFilter("all")}
                >
                  All drivers <span>{fleet.length}</span>
                </button>
                <button
                  className={driverFilter === "available" ? "selected" : ""}
                  onClick={() => setDriverFilter("available")}
                >
                  Available <span>{available.length}</span>
                </button>
                {isAdmin && (
                  <button
                    className={driverFilter === "pending" ? "selected" : ""}
                    onClick={() => setDriverFilter("pending")}
                  >
                    Needs approval <span>{pendingDrivers.length}</span>
                  </button>
                )}
              </div>
              <div className="drivers-grid">
                {visibleDrivers.map((d, i) => (
                  <section className="panel driver-card" key={d.id}>
                    <div className="driver-card-top">
                      <span className={`avatar large-avatar tone-${i % 4}`}>
                        {initials(d.name)}
                      </span>
                      <span className={`approval-badge ${d.approval}`}>
                        {d.approval}
                      </span>
                    </div>
                    <h2>{d.name}</h2>
                    <p>
                      <Bike size={15} />
                      {d.vehicle} <span>·</span>{" "}
                      {d.online
                        ? d.busy
                          ? "On delivery"
                          : "Available"
                        : "Offline"}
                    </p>
                    <div className="driver-card-details">
                      <span>
                        <MapPin size={14} />
                        {d.branch_ids.map(branchName).join(" & ")}
                      </span>
                      <a href={`tel:${d.phone}`}>
                        <Phone size={14} />
                        {d.phone}
                      </a>
                    </div>
                    {isAdmin && (
                      <div className="driver-card-actions">
                        {d.approval !== "approved" ? (
                          <>
                            <button
                              className="btn primary"
                              disabled={busy}
                              onClick={() =>
                                void act(
                                  {
                                    action: "driver_status",
                                    driver_id: d.id,
                                    approval: "approved",
                                  },
                                  "Driver approved. They can now go online.",
                                )
                              }
                            >
                              <Check size={15} /> Approve driver
                            </button>
                            {d.approval === "pending" && (
                              <button
                                className="btn"
                                disabled={busy}
                                onClick={() =>
                                  void act(
                                    {
                                      action: "driver_status",
                                      driver_id: d.id,
                                      approval: "rejected",
                                    },
                                    "Driver application rejected.",
                                  )
                                }
                              >
                                Reject
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            className="btn"
                            disabled={busy || d.busy}
                            title={
                              d.busy
                                ? "Resolve the active delivery first"
                                : "Suspend driver access"
                            }
                            onClick={() =>
                              void act(
                                {
                                  action: "driver_status",
                                  driver_id: d.id,
                                  approval: "suspended",
                                },
                                "Driver suspended.",
                              )
                            }
                          >
                            Suspend access
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                ))}
                {!visibleDrivers.length && (
                  <Empty
                    icon={<Bike size={26} />}
                    title="No drivers in this view"
                    text="Choose another filter to see your team."
                  />
                )}
              </div>
            </>
          )}

          {page === "reports" && (
            <>
              <div className="report-toolbar">
                <span>
                  All amounts in Saudi riyals. Completed deliveries only.
                </span>
                <button className="btn" onClick={exportCSV}>
                  <ArrowDownToLine size={16} /> Export CSV
                </button>
              </div>
              <div className="report-grid">
                <section className="panel report-breakdown">
                  <div className="panel-header">
                    <h2>Delivery breakdown</h2>
                    <span className="subtle-count">
                      {delivered.length} delivered
                    </span>
                  </div>
                  <div className="money-row">
                    <span>{isDriver ? "Delivery earnings" : "Food sales"}</span>
                    <strong>
                      SAR{" "}
                      {money(
                        isDriver
                          ? earnings.reduce((s, e) => s + e.amount, 0)
                          : sales,
                        true,
                      )}
                    </strong>
                  </div>
                  {!isDriver && (
                    <div className="money-row">
                      <span>Delivery fees</span>
                      <strong>
                        SAR{" "}
                        {money(
                          financialDelivered.reduce(
                            (s, o) => s + o.delivery_fee,
                            0,
                          ),
                          true,
                        )}
                      </strong>
                    </div>
                  )}
                  <div className="money-row">
                    <span>
                      {isDriver ? "Completed deliveries" : "Driver earnings"}
                    </span>
                    <strong>
                      {isDriver ? (
                        delivered.length
                      ) : (
                        <>
                          SAR{" "}
                          {money(
                            earnings.reduce((s, e) => s + e.amount, 0),
                            true,
                          )}
                        </>
                      )}
                    </strong>
                  </div>
                  {!isDriver && (
                    <div className="money-row total">
                      <span>Retained delivery fees</span>
                      <strong>
                        SAR{" "}
                        {money(
                          financialDelivered.reduce(
                            (s, o) => s + o.delivery_fee,
                            0,
                          ) - earnings.reduce((s, e) => s + e.amount, 0),
                          true,
                        )}
                      </strong>
                    </div>
                  )}
                  <p className="report-disclaimer">
                    Earnings are frozen at acceptance and credited once on
                    completion. Cash settlement and payout reconciliation are
                    planned for the next milestone.
                  </p>
                </section>
                <section className="panel cash-card">
                  <Wallet size={25} />
                  <span>
                    {isDriver
                      ? "YOUR COMPLETED DELIVERY EARNINGS"
                      : "CASH COLLECTED"}
                  </span>
                  <h2>
                    <small>SAR</small>{" "}
                    {money(
                      isDriver
                        ? earnings.reduce((s, e) => s + e.amount, 0)
                        : financialDelivered.reduce(
                            (s, o) => s + (o.cash_collected ?? 0),
                            0,
                          ),
                      true,
                    )}
                  </h2>
                  <p>
                    {isDriver
                      ? "Every completed delivery counts. Your earnings are recorded once and kept in your personal history."
                      : "Full customer payments recorded on completed cash deliveries. Driver earnings are tracked separately."}
                  </p>
                  <div className="cash-card-footer">
                    <ShieldCheck size={16} /> No automatic earnings deductions
                  </div>
                </section>
              </div>
              <section className="panel">
                <div className="panel-header">
                  <h2>Completed deliveries</h2>
                </div>
                <div className="table-scroll">
                  <table className="orders-table reports-table">
                    <thead>
                      <tr>
                        <th>ORDER</th>
                        <th>BRANCH</th>
                        <th>COMPLETED</th>
                        {!isDriver && <th>FOOD SALES</th>}
                        <th>DRIVER EARNINGS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {delivered.map((o) => (
                        <tr key={o.id}>
                          <td>
                            <strong>#{o.reference}</strong>
                          </td>
                          <td>{branchName(o.branch_id)}</td>
                          <td>
                            {o.completed_at
                              ? riyadhDate(o.completed_at, {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "—"}
                          </td>
                          {!isDriver && (
                            <td>SAR {money(o.food_total, true)}</td>
                          )}
                          <td>SAR {money(o.accepted_earnings ?? 0, true)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!delivered.length && (
                    <Empty
                      icon={<Wallet size={24} />}
                      title="The first delivery is just the start."
                      text="Completed delivery earnings will appear here."
                    />
                  )}
                </div>
              </section>
            </>
          )}

          {page === "branches" && (
            <div className="branches-grid">
              {data.branches.map((b) => (
                <section className="panel branch-card" key={b.id}>
                  <CoverageMap branches={[b]} />
                  <div className="branch-card-body">
                    <div className="branch-card-title">
                      <span className="branch-icon">
                        <Store size={22} />
                      </span>
                      <div>
                        <h2>Rustic Grill · {b.name}</h2>
                        <p>{b.address}</p>
                      </div>
                    </div>
                    <div className="branch-counts">
                      <span>
                        <strong>
                          {
                            data.orders.filter(
                              (o) =>
                                o.branch_id === b.id &&
                                !terminal(o.status) &&
                                o.status !== "draft",
                            ).length
                          }
                        </strong>{" "}
                        active orders
                      </span>
                      <span>
                        <strong>
                          {
                            data.orders.filter(
                              (o) =>
                                o.branch_id === b.id &&
                                o.status === "delivered",
                            ).length
                          }
                        </strong>{" "}
                        delivered today
                      </span>
                    </div>
                    <button
                      className="btn"
                      onClick={() => {
                        setBranch(b.id);
                        setTab("active");
                        go("orders");
                      }}
                    >
                      View branch orders <ChevronRight size={15} />
                    </button>
                  </div>
                </section>
              ))}
            </div>
          )}
          {page === "activity" && (
            <section className="panel">
              <div className="panel-header">
                <h2>Order history</h2>
                <span className="muted">Saudi time · latest 30 updates</span>
              </div>
              <div className="full-activity">
                {data.activity.map((a) => (
                  <div className="activity-item" key={a.id}>
                    <span className="activity-bubble">
                      <ActivityIcon size={16} />
                    </span>
                    <div>
                      <p>
                        <strong>#{a.reference}</strong> {a.action}
                      </p>
                      <small>
                        {a.actor}
                        {a.reason ? ` · Reason: ${a.reason}` : ""}
                      </small>
                    </div>
                    <time>
                      {riyadhDate(a.created_at, {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                ))}
                {!data.activity.length && (
                  <Empty
                    icon={<ActivityIcon size={24} />}
                    title="A fresh start."
                    text="Order updates will be recorded here."
                  />
                )}
              </div>
            </section>
          )}
          {page === "settings" && (
            <div className="settings-grid">
              <PhoneNotifications demo={data.mode === "demo"} />
              <section className="panel settings-panel">
                <h2>Your account</h2>
                <div className="setting-line">
                  <span>Name</span>
                  <strong>{data.user.name}</strong>
                </div>
                <div className="setting-line">
                  <span>Role</span>
                  <strong className="capitalize">{data.user.role}</strong>
                </div>
                <div className="setting-line">
                  <span>Reporting timezone</span>
                  <strong>Asia/Riyadh (UTC+3)</strong>
                </div>
                <div className="setting-line">
                  <span>Currency</span>
                  <strong>SAR · Saudi riyal</strong>
                </div>
                <p className="muted">
                  Account roles and branch assignments are managed by your
                  administrator.
                </p>
              </section>
              <section className="panel settings-panel">
                <h2>Rustic identity</h2>
                <img
                  className="settings-logo"
                  src="/logo.png"
                  alt="Rustic Grill"
                />
                <div className="palette">
                  <span style={{ background: "#a31c20" }} />
                  <span style={{ background: "#242722" }} />
                  <span style={{ background: "#31594a" }} />
                  <span
                    style={{ background: "#f6f6f2", border: "1px solid #ddd" }}
                  />
                </div>
                <p className="muted">
                  Rustic red · Charcoal · Herb green · Warm white
                </p>
                <div className="setting-line">
                  <span>Connection</span>
                  <strong>
                    {data.mode === "demo"
                      ? "Fictional demo"
                      : "Supabase connected"}
                  </strong>
                </div>
                <div className="setting-line">
                  <span>WEEVI integration</span>
                  <strong>Disconnected</strong>
                </div>
              </section>
            </div>
          )}
          <footer className="main-footer">
            <span>
              <span className="footer-brand">RUSTIC</span> Good food, all the
              way home.
            </span>
            <span>
              Crafted for the everyday rush.{" "}
              <span className="footer-dot">·</span> Saudi time (GMT+3)
            </span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <span className="toast-icon">
            <Check size={16} />
          </span>
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {orderModal && (
        <OrderForm
          branches={data.branches}
          initialBranch={branch}
          busy={busy}
          onClose={() => setOrderModal(false)}
          onSubmit={async (order) => {
            if (
              await act(
                { action: "create", order },
                order.draft
                  ? "Draft saved. Publish it when you’re ready."
                  : "Order published. Available drivers can now accept it.",
              )
            ) {
              setOrderModal(false);
              setTab(order.draft ? "all" : "active");
            }
          }}
        />
      )}
      {selectedOrder && (
        <OrderDetail
          order={selectedOrder}
          data={data}
          busy={busy}
          onClose={() => setSelected(null)}
          act={act}
        />
      )}
      {notifications && (
        <Modal
          title="Fresh from the workspace"
          subtitle="The latest delivery updates."
          onClose={() => setNotifications(false)}
        >
          <div className="notification-list">
            {data.activity.slice(0, 10).map((a) => (
              <div className="activity-item" key={a.id}>
                <span className="activity-bubble">
                  <Bell size={15} />
                </span>
                <div>
                  <p>
                    <strong>#{a.reference}</strong> {a.action.toLowerCase()}
                  </p>
                  <small>
                    {a.actor} · {elapsed(a.created_at)}
                  </small>
                </div>
              </div>
            ))}
            {!data.activity.length && <p>You’re all caught up.</p>}
          </div>
        </Modal>
      )}
      {help && (
        <Modal
          title="A smoother dispatch starts here."
          subtitle="A quick guide to Rustic Dispatch."
          onClose={() => setHelp(false)}
        >
          <div className="help-content">
            <p>
              <strong>1. Create an order.</strong> Choose a branch, enter the
              customer details, and publish. Kitchen preparation runs separately
              from delivery.
            </p>
            <p>
              <strong>2. Find the right driver.</strong> Approved drivers go
              online and see eligible offers. The first successful acceptance
              wins. Customer details stay private until then.
            </p>
            <p>
              <strong>3. From grill to doorstep.</strong> Mark the kitchen
              ready, confirm pickup, then complete delivery and confirm any cash
              collected.
            </p>
            {data.mode === "demo" && (
              <div className="help-demo">
                <Users size={20} />
                <p>
                  Use the profile menu to switch between admin, manager, and two
                  drivers. Changes are shared across tabs and reset when the
                  server restarts.
                </p>
              </div>
            )}
            <p className="muted">
              For account access or an issue after pickup, contact your branch
              manager. WEEVI is not connected.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
  footer,
  accent = "neutral",
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  footer: ReactNode;
  accent?: string;
}) {
  return (
    <section className={`stat-card ${accent}`}>
      <div className="stat-top">
        <span>{label}</span>
        <span className="stat-icon">{icon}</span>
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-footer">{footer}</div>
    </section>
  );
}
function Status({ order }: { order: Order }) {
  return (
    <span className={`status-badge ${order.status}`}>
      <i />
      {order.test_order && "TEST · "}
      {order.customer_order && order.status === "draft"
        ? order.customer_confirmed_at
          ? "Accepted · publish to drivers"
          : "New online order"
        : (deliveryStatusLabel(order) ?? statusLabel[order.status])}
    </span>
  );
}
function Empty({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="empty-state">
      <span>{icon}</span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const el = ref.current;
    el?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = el?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input, select, textarea, [tabindex="0"]',
      );
      if (!items?.length) return;
      const first = items[0],
        last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el?.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = overflow;
      el?.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <h2 id="modal-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function OrderForm({
  branches,
  initialBranch,
  busy,
  onClose,
  onSubmit,
}: {
  branches: Snapshot["branches"];
  initialBranch: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (order: NewOrder) => Promise<void>;
}) {
  const [draft, setDraft] = useState(false),
    [localError, setLocalError] = useState("");
  const [branchId, setBranchId] = useState(
    initialBranch !== "all" ? initialBranch : branches[0]?.id,
  );
  const [deliveryPin, setDeliveryPin] = useState<MapPoint | null>(null);
  const [address, setAddress] = useState(""),
    [district, setDistrict] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError("");
    const fd = new FormData(e.currentTarget);
    if (!draft && !deliveryPin) {
      setLocalError(
        "Choose the delivery address on the map before publishing.",
      );
      return;
    }
    await onSubmit({
      branch_id: String(fd.get("branch")),
      district: String(fd.get("district")),
      food_total: Math.round(Number(fd.get("food")) * 100),
      delivery_fee: Math.round(Number(fd.get("fee")) * 100),
      payment: fd.get("payment") as "cash" | "prepaid",
      prep_minutes: Number(fd.get("prep")),
      draft,
      external_reference: String(fd.get("reference")),
      details: {
        customer_name: String(fd.get("name")),
        phone: String(fd.get("phone")),
        address: String(fd.get("address")),
        notes: String(fd.get("notes")),
        latitude: deliveryPin?.latitude ?? null,
        longitude: deliveryPin?.longitude ?? null,
      },
    });
  };
  return (
    <Modal
      wide
      title="New order"
      subtitle="Enter the customer and delivery details, then publish."
      onClose={onClose}
    >
      <form onSubmit={submit} className="order-form">
        <div className="form-section-title">
          <Store size={16} /> Pickup & preparation
        </div>
        <div className="form-grid">
          <label>
            Pickup branch
            <select
              name="branch"
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setDeliveryPin(null);
                setAddress("");
                setDistrict("");
              }}
              required
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Rustic Grill · {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Preparation time <span>minutes</span>
            <input
              name="prep"
              type="number"
              min="0"
              max="180"
              defaultValue="15"
              required
            />
          </label>
        </div>
        <div className="form-section-title">
          <Users size={16} /> Customer & destination
        </div>
        <div className="form-grid">
          <label>
            Customer name
            <input
              name="name"
              autoComplete="name"
              placeholder="Full name"
              maxLength={150}
              required
            />
          </label>
          <label>
            Mobile number
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="+966 5X XXX XXXX"
              maxLength={20}
              required
            />
          </label>
          <label>
            District
            <input
              name="district"
              placeholder="e.g. Madinah"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              maxLength={100}
              required
            />
          </label>
        </div>
        <AddressPicker
          branch={branches.find((b) => b.id === branchId)}
          value={deliveryPin}
          onChange={(point) => {
            setDeliveryPin(point);
            setLocalError("");
          }}
          address={address}
          onAddressChange={setAddress}
          onDistrictChange={setDistrict}
        />
        <label>
          Delivery instructions <span>optional</span>
          <textarea
            name="notes"
            placeholder="Anything the driver should know?"
            rows={2}
            maxLength={1000}
          />
        </label>
        <div className="form-section-title">
          <Wallet size={16} /> Payment details
        </div>
        <div className="form-grid three">
          <label>
            Food total <span>SAR</span>
            <input
              name="food"
              type="number"
              step="0.01"
              min="0"
              max="100000"
              placeholder="0.00"
              required
            />
          </label>
          <label>
            Delivery fee <span>SAR</span>
            <input
              name="fee"
              type="number"
              step="0.01"
              min="0"
              max="1000"
              defaultValue="15.00"
              required
            />
          </label>
          <label>
            Payment
            <select name="payment">
              <option value="prepaid">Prepaid</option>
              <option value="cash">Cash on delivery</option>
            </select>
          </label>
        </div>
        <label>
          External reference <span>optional · manual reference only</span>
          <input
            name="reference"
            maxLength={100}
            placeholder="Reference from your ordering system"
          />
        </label>
        {localError && (
          <p className="form-error" role="alert">
            {localError}
          </p>
        )}
        <div className="form-privacy">
          <ShieldCheck size={16} />
          <span>
            Customer details are shared only with your assigned driver.
          </span>
        </div>
        <div className="modal-actions">
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <div>
            <button
              className="btn"
              type="submit"
              disabled={busy}
              onClick={() => setDraft(true)}
            >
              Save draft
            </button>
            <button
              className="btn primary"
              type="submit"
              disabled={busy}
              onClick={() => setDraft(false)}
            >
              {busy ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Radio size={16} />
              )}{" "}
              Publish order
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function OrderDetail({
  order: o,
  data,
  busy,
  onClose,
  act,
}: {
  order: Order;
  data: Snapshot;
  busy: boolean;
  onClose: () => void;
  act: (cmd: Command, message: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState(""),
    [cash, setCash] = useState(false);
  const [rejecting, setRejecting] = useState(false),
    [rejectionMessage, setRejectionMessage] = useState("");
  const manager = data.user.role !== "driver",
    mine = o.driver_id === data.user.id,
    driver = data.drivers.find((d) => d.id === o.driver_id),
    branch = data.branches.find((b) => b.id === o.branch_id);
  const change = (status: OrderStatus) =>
    void act(
      {
        action: "status",
        order_id: o.id,
        status,
        reason: reason.trim(),
        cash_collected: cash ? o.food_total + o.delivery_fee : undefined,
      },
      status === "delivered"
        ? o.test_order
          ? "Test delivery completed. No wallet credit was created."
          : "Delivered. Earnings have been recorded once."
        : "Delivery status updated.",
    );
  return (
    <Modal
      title={`Order #${o.reference}`}
      subtitle={`${branch?.name} · ${riyadhDate(o.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} Saudi time`}
      onClose={onClose}
    >
      <div className="order-detail">
        {o.test_order && (
          <div className="online-review">
            <strong>TEST ORDER · Moyasar sandbox</strong>
            <p>
              No real money was charged. Do not prepare real food. This delivery
              does not credit the driver wallet.
            </p>
          </div>
        )}
        {manager && o.customer_order && o.status === "draft" && (
          <section className="online-review">
            <h3>
              {o.customer_confirmed_at
                ? "Order accepted · ready to publish"
                : "New online order · restaurant review"}
            </h3>
            <p>
              {o.customer_confirmed_at
                ? "The customer has been notified. Publish this order when you are ready to find a driver."
                : "This order was created automatically from the customer website. Review the food, address and total, then accept or reject it."}
            </p>
            <div className="online-review-actions">
              {!o.customer_confirmed_at ? (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      {
                        action: "review_customer",
                        order_id: o.id,
                        accept: true,
                      },
                      "Order accepted. Publish it to alert drivers.",
                    )
                  }
                >
                  <Check size={16} />
                  Accept order
                </button>
              ) : (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      { action: "broadcast", order_id: o.id },
                      "Order published. Eligible drivers have been alerted.",
                    )
                  }
                >
                  <Radio size={16} />
                  Publish to drivers
                </button>
              )}
              <button
                className="btn"
                disabled={busy}
                onClick={() => setRejecting(!rejecting)}
              >
                {rejecting ? "Keep order" : "Reject order"}
              </button>
            </div>
            {rejecting && (
              <div>
                <label>
                  Message to the customer
                  <textarea
                    value={rejectionMessage}
                    onChange={(e) => setRejectionMessage(e.target.value)}
                    maxLength={500}
                    placeholder="e.g. Sorry, this item is sold out. Please choose another dish."
                  />
                </label>
                <p>
                  This message will appear in the customer's order and their
                  notification.
                </p>
                <button
                  className="btn primary"
                  disabled={busy || !rejectionMessage.trim()}
                  onClick={async () => {
                    if (
                      await act(
                        {
                          action: "review_customer",
                          order_id: o.id,
                          accept: false,
                          message: rejectionMessage.trim(),
                        },
                        "Order rejected and the customer has been notified.",
                      )
                    )
                      setRejecting(false);
                  }}
                >
                  Confirm rejection
                </button>
              </div>
            )}
          </section>
        )}
        {manager &&
          o.status === "cancelled" &&
          o.details?.restaurant_message && (
            <div className="online-review">
              <h3>Message sent to the customer</h3>
              <p>{o.details.restaurant_message}</p>
            </div>
          )}
        <div className="detail-status">
          <Status order={o} />
          <span className={`kitchen-badge ${o.kitchen_status}`}>
            <CookingPot size={14} />
            Kitchen {o.kitchen_status}
          </span>
        </div>
        {manager && o.status === "arrived" && !o.arrival_confirmed_at && (
          <div className="arrival-confirmation">
            <MapPin size={24} />
            <div>
              <strong>The driver is at your restaurant</strong>
              <p>
                Check that {driver?.name ?? "the driver"} is at the counter,
                then confirm their arrival.
              </p>
            </div>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "confirm_arrival", order_id: o.id },
                  "Driver arrival confirmed. They can collect the food when it’s ready.",
                )
              }
            >
              <Check size={17} /> Confirm driver arrival
            </button>
          </div>
        )}
        <div className="journey">
          <span className="journey-stop">
            <Store size={18} />
          </span>
          <div>
            <small>PICKUP</small>
            <strong>Rustic Grill · {branch?.name}</strong>
            <p>{branch?.address}</p>
            {branchNavigationUrl(branch) && (
              <a
                className="text-button pickup-map-link"
                href={branchNavigationUrl(branch)!}
                target="_blank"
                rel="noreferrer"
              >
                <MapPin size={15} />
                Pickup directions
              </a>
            )}
          </div>
          <span className="journey-stop destination">
            <MapPin size={18} />
          </span>
          <div>
            <small>DELIVERY</small>
            <strong>{o.district}</strong>
            <p>
              {o.details?.address ??
                (terminal(o.status)
                  ? "Exact destination removed from your delivery history."
                  : "Exact destination is protected until acceptance.")}
            </p>
          </div>
        </div>
        <OrderItemsList items={o.items} />
        <StaffDeliveryMap order={o} branch={branch} />
        {o.details ? (
          <div className="customer-details">
            <div>
              <span className="avatar">
                {initials(o.details.customer_name)}
              </span>
              <span>
                <strong>{o.details.customer_name}</strong>
                <small>Customer</small>
              </span>
              <a href={`tel:${o.details.phone}`} className="btn">
                <Phone size={15} /> Call customer
              </a>
            </div>
            {o.details.notes && (
              <p>
                <FileText size={15} />
                {o.details.notes}
              </p>
            )}
            {o.details.latitude !== null && o.details.longitude !== null && (
              <a
                className="text-button"
                href={`https://www.google.com/maps/dir/?api=1&destination=${o.details.latitude},${o.details.longitude}`}
                target="_blank"
                rel="noreferrer"
              >
                <MapPin size={15} /> Open navigation <ArrowUpRight size={14} />
              </a>
            )}
          </div>
        ) : (
          <div className="privacy-note">
            <ShieldCheck size={20} />
            <p>
              {terminal(o.status)
                ? "Customer details are no longer accessible after delivery."
                : "Accept this delivery to securely unlock customer details."}
            </p>
          </div>
        )}
        {driver && (
          <div className="assigned-driver">
            <Bike size={18} />
            <div>
              <small>ASSIGNED DRIVER</small>
              <strong>{driver.name}</strong>
            </div>
            {manager && (
              <a className="btn" href={`tel:${driver.phone}`}>
                <Phone size={14} /> Contact
              </a>
            )}
          </div>
        )}
        <div className="detail-money">
          {o.details && (
            <>
              <div>
                <span>Food total</span>
                <strong>SAR {money(o.food_total, true)}</strong>
              </div>
              <div>
                <span>Delivery fee</span>
                <strong>SAR {money(o.delivery_fee, true)}</strong>
              </div>
              <div className="total">
                <span>
                  {o.payment === "cash" ? "Cash to collect" : "Total · prepaid"}
                </span>
                <strong>
                  SAR {money(o.food_total + o.delivery_fee, true)}
                </strong>
              </div>
            </>
          )}
          {!manager && (
            <div className="earning-line">
              <span>Your delivery earnings</span>
              <strong>
                SAR{" "}
                {money(
                  o.accepted_earnings ??
                    o.offer_earnings ??
                    Math.round(o.delivery_fee * 0.8),
                  true,
                )}
              </strong>
            </div>
          )}
        </div>
        {o.driver_id && !terminal(o.status) && <DeliveryProgress order={o} />}
        {manager && (
          <CheckpointGallery key={o.id} orderId={o.id} status={o.status} />
        )}
        {manager && o.status === "arrived" && o.arrival_confirmed_at && (
          <p className="detail-note">
            {o.picked_up_at
              ? "Food collected. The driver can now start delivery."
              : o.kitchen_status === "ready"
                ? "Arrival confirmed and food ready. Waiting for the driver to confirm collection."
                : "Driver arrival confirmed. Mark the kitchen ready when the food is prepared."}
          </p>
        )}
        {manager &&
          !terminal(o.status) &&
          !(o.customer_order && o.status === "draft") && (
            <label className="reason-label">
              Update reason <span>required for delivery status changes</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Confirmed handover at the counter"
                maxLength={500}
              />
            </label>
          )}
        {!manager &&
          o.status === "out_for_delivery" &&
          o.payment === "cash" && (
            <label className="cash-confirm">
              <input
                type="checkbox"
                checked={cash}
                onChange={(e) => setCash(e.target.checked)}
              />
              <span>
                I confirm SAR {money(o.food_total + o.delivery_fee, true)} has
                been collected.
              </span>
            </label>
          )}
        <div className="detail-actions">
          {!manager && o.status === "awaiting_driver" && (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  if (
                    await act(
                      { action: "decline", order_id: o.id },
                      "Offer dismissed for you.",
                    )
                  )
                    onClose();
                }}
              >
                Decline
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: "accept", order_id: o.id },
                    "It’s yours. Customer details are now available.",
                  )
                }
              >
                <Check size={16} /> Accept delivery
              </button>
            </>
          )}
          {manager && o.status === "draft" && !o.customer_order && (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "broadcast", order_id: o.id },
                  "Order published to eligible drivers.",
                )
              }
            >
              <Radio size={16} /> Publish order
            </button>
          )}
          {manager && o.status === "awaiting_driver" && (
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "broadcast", order_id: o.id },
                  "Offer broadcast again to available drivers.",
                )
              }
            >
              <Radio size={16} /> Broadcast again
            </button>
          )}
          {manager &&
            o.kitchen_status === "preparing" &&
            !(
              o.customer_order &&
              o.status === "draft" &&
              !o.customer_confirmed_at
            ) &&
            !terminal(o.status) && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: "kitchen", order_id: o.id },
                    "Kitchen marked ready for pickup.",
                  )
                }
              >
                <CookingPot size={16} /> Kitchen ready
              </button>
            )}
          {!manager && mine && o.status === "assigned" && (
            <button
              className="btn"
              disabled={busy || (manager && !reason.trim())}
              onClick={() => change("arrived")}
            >
              <MapPin size={16} />{" "}
              {manager ? "Confirm arrival" : "I’ve arrived"}
            </button>
          )}
          {!manager &&
            mine &&
            o.status === "arrived" &&
            o.arrival_confirmed_at &&
            !o.picked_up_at && (
              <button
                className="btn primary"
                disabled={busy || o.kitchen_status !== "ready"}
                onClick={() =>
                  void act(
                    { action: "pickup", order_id: o.id },
                    "Food collected. Start delivery when ready.",
                  )
                }
              >
                <Package size={16} /> Food collected
              </button>
            )}
          {(manager || mine) && o.status === "arrived" && o.picked_up_at && (
            <button
              className="btn primary"
              disabled={
                busy ||
                o.kitchen_status !== "ready" ||
                (manager && !reason.trim())
              }
              onClick={() => change("out_for_delivery")}
            >
              <Bike size={16} /> Start delivery
            </button>
          )}
          {manager && o.status === "out_for_delivery" && (
            <p className="detail-note">
              The driver will complete delivery with a drop-off photo.
            </p>
          )}
          {!manager && mine && o.status === "out_for_delivery" && (
            <button
              className="btn primary"
              disabled={
                busy ||
                (manager && !reason.trim()) ||
                (o.payment === "cash" && !cash)
              }
              onClick={() => change("delivered")}
            >
              <CheckCheck size={17} /> Complete delivery
            </button>
          )}
          {manager &&
            !(o.customer_order && o.status === "draft") &&
            !o.picked_up_at &&
            ["draft", "awaiting_driver", "assigned", "arrived"].includes(
              o.status,
            ) && (
              <button
                className="text-button danger"
                disabled={busy || !reason.trim()}
                onClick={() => change("cancelled")}
              >
                Cancel order
              </button>
            )}
        </div>
        {(manager || mine) &&
          !o.picked_up_at &&
          ["assigned", "arrived"].includes(o.status) && (
            <div className="release-assignment">
              <label>
                Release before pickup <span>requires a reason</span>
                {!manager && (
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why can’t you complete this delivery?"
                    maxLength={500}
                  />
                )}
              </label>
              <button
                className="text-button danger"
                disabled={busy || !reason.trim()}
                onClick={() => change("awaiting_driver")}
              >
                Release & reopen offer
              </button>
            </div>
          )}
        {(o.status === "out_for_delivery" || o.picked_up_at) &&
          !terminal(o.status) && (
            <p className="detail-note">
              An issue after pickup? Contact the branch manager. The assignment
              stays with this driver.
            </p>
          )}
      </div>
    </Modal>
  );
}

function Login({
  onSuccess,
  onAttempt,
  accessError,
}: {
  onSuccess: () => void;
  onAttempt: () => void;
  accessError: string;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    onAttempt();
    const form = new FormData(e.currentTarget);
    const result = await getBrowserClient()!.auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else onSuccess();
  };
  return (
    <div className="login-page">
      <div className="login-brand-panel">
        <img src="/logo.png" alt="Rustic Grill" />
        <div>
          <span>FROM GRILL TO DOORSTEP</span>
          <h1>
            Good food.
            <br />
            Great delivery.
            <br />
            <em>One team.</em>
          </h1>
          <p>A little coordination. A lot of happy customers.</p>
        </div>
        <small>RUSTIC DELIVERY WORKSPACE</small>
      </div>
      <div className="login-form-panel">
        <form onSubmit={submit}>
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Staff sign in</h2>
          <p>
            Admins, managers and drivers sign in here. Your account opens your
            dashboard automatically.
          </p>
          <label>
            Email address
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@rustic.example"
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {(error || accessError) && (
            <p className="form-error" role="alert">
              {error || accessError}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <ShieldCheck size={17} />
            )}{" "}
            Sign in
          </button>
          <small>Need access? Contact your Rustic administrator.</small>
          <a className="login-customer-link" href="/">
            Back to customer website
          </a>
        </form>
      </div>
    </div>
  );
}
