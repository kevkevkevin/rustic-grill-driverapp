import type { OrderItem } from "./store-types";
export type Role = "admin" | "manager" | "driver";
export type OrderStatus =
  | "draft"
  | "awaiting_driver"
  | "assigned"
  | "arrived"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";
export type Approval = "pending" | "approved" | "rejected" | "suspended";
export type User = { id: string; name: string; role: Role; active: boolean };
export type Branch = {
  id: string;
  name: string;
  district: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
};
export type Driver = {
  id: string;
  name: string;
  phone: string;
  vehicle: string;
  approval: Approval;
  online: boolean;
  busy: boolean;
  branch_ids: string[];
};
export type PrivateDetails = {
  restaurant_message?: string | null;
  customer_name: string;
  phone: string;
  address: string;
  notes: string;
  latitude: number | null;
  longitude: number | null;
};
export type Order = {
  test_order?: boolean;
  customer_id?: string | null; // Demo server ownership; never sent in staff snapshots.
  customer_order?: boolean;
  customer_confirmed_at?: string | null;
  items?: OrderItem[];
  id: string;
  reference: string;
  branch_id: string;
  district: string;
  status: OrderStatus;
  kitchen_status: "preparing" | "ready";
  food_total: number;
  delivery_fee: number;
  payment: "cash" | "prepaid";
  prep_minutes: number;
  created_at: string;
  driver_id: string | null;
  accepted_earnings: number | null;
  offer_earnings?: number;
  completed_at: string | null;
  arrival_confirmed_at?: string | null;
  picked_up_at?: string | null;
  cash_collected: number | null;
  external_reference: string;
  details?: PrivateDetails;
  delivery_area_latitude?: number | null;
  delivery_area_longitude?: number | null;
};
export type Activity = {
  id: string;
  order_id: string;
  reference: string;
  actor: string;
  action: string;
  reason: string;
  created_at: string;
};
export type Earning = {
  id: string;
  order_id: string;
  driver_id: string;
  amount: number;
  created_at: string;
};
export type Snapshot = {
  mode: "demo" | "live";
  user: User;
  branches: Branch[];
  orders: Order[];
  drivers: Driver[];
  activity: Activity[];
  earnings: Earning[];
};
export type NewOrder = {
  branch_id: string;
  district: string;
  food_total: number;
  delivery_fee: number;
  payment: "cash" | "prepaid";
  prep_minutes: number;
  details: PrivateDetails;
  draft: boolean;
  external_reference: string;
};
export type Command =
  | {
      action: "review_customer";
      order_id: string;
      accept: boolean;
      message?: string;
    }
  | { action: "create"; order: NewOrder }
  | { action: "accept" | "decline" | "broadcast" | "kitchen"; order_id: string }
  | { action: "confirm_arrival" | "pickup"; order_id: string }
  | {
      action: "status";
      order_id: string;
      status: OrderStatus;
      reason?: string;
      cash_collected?: number;
      photo?: string;
    }
  | { action: "availability"; online: boolean }
  | { action: "driver_status"; driver_id: string; approval: Approval };

export const statusLabel: Record<OrderStatus, string> = {
  draft: "Draft",
  awaiting_driver: "Awaiting driver",
  assigned: "Driver assigned",
  arrived: "At restaurant",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
export const terminal = (status: OrderStatus) =>
  status === "delivered" || status === "cancelled";
export const money = (halalas: number, decimals = false) =>
  (halalas / 100).toLocaleString("en-SA", {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
export const riyadhDate = (
  date: string | Date,
  options: Intl.DateTimeFormatOptions = {},
) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh",
    ...options,
  }).format(new Date(date));
