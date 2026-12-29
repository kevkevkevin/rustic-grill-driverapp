import type { MapPoint, RoadRoute } from "./maps";
import type { OnlineLocation } from "./online-location";
export type City = "madinah" | "makkah";
export const cityBranch: Record<City, string> = {
  madinah: "10000000-0000-4000-8000-000000000001",
  makkah: "10000000-0000-4000-8000-000000000002",
};
export const cityName = (city: City) =>
  city === "madinah" ? "Madinah" : "Makkah";
export type MenuConfig = {
  en: string;
  ar: string;
  img?: string;
  image_url?: string;
  den?: string;
  dar?: string;
  kcal?: number | null;
  kind?: string;
  side?: string;
  choose?: [string, string, number | null][];
  opts?: { img: string; en: string; ar: string }[];
  [key: string]: unknown;
};
export type MenuCategory = {
  id: string;
  config: MenuConfig;
  sort_order: number;
  enabled: boolean;
};
export type MenuItem = {
  id: string;
  category_id: string;
  config: MenuConfig;
  price: number;
  sort_order: number;
  archived: boolean;
  version: number;
};
export type Availability = {
  item_id: string;
  city: City;
  visible: boolean;
  available: boolean;
};
export type Shop = {
  city: City;
  delivery_fee: number | null;
  accepting_orders: boolean;
  version: number;
};
export type Catalog = {
  settings: Record<string, unknown>;
  categories: MenuCategory[];
  items: MenuItem[];
  availability: Availability[];
  shops: Shop[];
};
export type CustomerProfile = {
  id: string;
  name: string;
  phone: string;
  city: City;
  language: "en" | "ar";
};
export type CustomerAddress = MapPoint & {
  id: string;
  label: string;
  city: City;
  address: string;
  district: string;
  notes: string;
};
export type CartLine = {
  key: string;
  item_id: string;
  quantity: number;
  side?: string;
  choice?: string;
  extras: string[];
};
export type OrderItem = {
  item_id: string;
  name: string;
  name_ar: string;
  quantity: number;
  unit_price: number;
  options: { en: string; ar: string; price: number }[];
  image: string;
};
export type CustomerOrder = {
  payment?: "cash" | "prepaid";
  test_order?: boolean;
  restaurant_message?: string | null;
  id: string;
  reference: string;
  city: City;
  status: string;
  kitchen_status: string;
  created_at: string;
  confirmed_at: string | null;
  arrival_confirmed_at: string | null;
  picked_up_at: string | null;
  completed_at: string | null;
  food_total: number;
  delivery_fee: number;
  details: {
    address: string;
    notes: string;
    latitude: number;
    longitude: number;
  };
  items: OrderItem[];
};
export type CustomerSnapshot = {
  profile: CustomerProfile | null;
  addresses: CustomerAddress[];
  orders: CustomerOrder[];
};
export type CustomerTracking = {
  location: OnlineLocation | null;
  route: RoadRoute | null;
  pickup: MapPoint;
  destination: MapPoint;
};
export function itemAvailable(catalog: Catalog, item: MenuItem, city: City) {
  const a = catalog.availability.find(
    (a) => a.item_id === item.id && a.city === city,
  );
  return (
    !item.archived &&
    catalog.categories.some((c) => c.id === item.category_id && c.enabled) &&
    !!a?.visible &&
    !!a.available
  );
}
export function itemImage(item: MenuItem) {
  return (
    item.config.image_url ||
    `/customer-menu/img/${item.config.img || "tenders"}.webp`
  );
}
