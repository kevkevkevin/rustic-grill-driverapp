import { randomUUID } from "node:crypto";
import { initialCatalog } from "./menu-catalog";
import { getDemoStore } from "./demo";
import { quoteCart, validCustomer } from "./store-validation";
import {
  cityBranch,
  type Catalog,
  type CustomerAddress,
  type CustomerProfile,
  type CustomerSnapshot,
  type CartLine,
  type City,
} from "./store-types";
import { isMapPoint } from "./maps";
class DemoCommerce {
  catalog = initialCatalog();
  profiles = new Map<string, CustomerProfile>();
  addresses = new Map<string, CustomerAddress[]>();
  keys = new Map<string, string>();
  snapshot(id: string): CustomerSnapshot {
    return {
      profile: this.profiles.get(id) || null,
      addresses: structuredClone(this.addresses.get(id) || []),
      orders: getDemoStore()
        .orders.filter((o) => o.customer_id === id)
        .map((o) => ({
          payment: o.payment,
          test_order: o.test_order,
          id: o.id,
          reference: o.reference,
          city: o.branch_id === cityBranch.madinah ? "madinah" : "makkah",
          status: o.status,
          kitchen_status: o.kitchen_status,
          created_at: o.created_at,
          confirmed_at: o.customer_confirmed_at || null,
          restaurant_message: o.details?.restaurant_message || null,
          arrival_confirmed_at: o.arrival_confirmed_at || null,
          picked_up_at: o.picked_up_at || null,
          completed_at: o.completed_at,
          food_total: o.food_total,
          delivery_fee: o.delivery_fee,
          details: {
            address: o.details!.address,
            notes: o.details!.notes,
            latitude: o.details!.latitude!,
            longitude: o.details!.longitude!,
          },
          items: o.items || [],
        })),
    };
  }
  command(id: string, action: string, input: Record<string, unknown>) {
    if (action === "profile") {
      if (!validCustomer(input))
        throw new Error("Enter your name, contact number and city.");
      this.profiles.set(id, {
        id,
        name: String(input.name).trim(),
        phone: String(input.phone),
        city: input.city as City,
        language: input.language === "ar" ? "ar" : "en",
      });
      return null;
    }
    if (action === "address") {
      if (!this.profiles.has(id))
        throw new Error("Save your customer profile first.");
      if (
        !isMapPoint({ latitude: input.latitude, longitude: input.longitude }) ||
        !["madinah", "makkah"].includes(String(input.city)) ||
        String(input.address || "").trim().length < 5 ||
        String(input.address).length > 500 ||
        !String(input.district || "").trim() ||
        String(input.notes || "").length > 1000
      )
        throw new Error("Enter a complete address and confirm its map pin.");
      const list = this.addresses.get(id) || [];
      const old = list.findIndex((a) => a.id === input.id);
      if (input.id && old < 0)
        throw new Error("Choose one of your saved addresses.");
      if (old < 0 && list.length >= 20)
        throw new Error("You can save up to 20 addresses.");
      const address = {
        ...input,
        id: old >= 0 ? String(input.id) : randomUUID(),
      } as CustomerAddress;
      if (old >= 0) list[old] = address;
      else list.push(address);
      this.addresses.set(id, list);
      return address.id;
    }
    if (action !== "checkout") throw new Error("Choose a customer action.");
    const key = id + ":" + String(input.checkout_key);
    if (this.keys.has(key)) return this.keys.get(key);
    const profile = this.profiles.get(id);
    if (!profile) throw new Error("Complete your customer profile first.");
    const address = this.addresses
      .get(id)
      ?.find((a) => a.id === input.address_id && a.city === input.city);
    if (!address) throw new Error("Choose a saved address in this city.");
    const shop = this.catalog.shops.find((s) => s.city === input.city);
    if (!shop?.accepting_orders || shop.delivery_fee === null)
      throw new Error("Online ordering is not open for this city yet.");
    if (input.payment !== "cash")
      throw new Error("Cash on delivery is available for this launch.");
    const quote = quoteCart(
      this.catalog,
      input.city as City,
      input.lines as CartLine[],
    );
    if (
      quote.total !== input.expected_total ||
      shop.delivery_fee !== input.expected_delivery_fee
    )
      throw new Error(
        "Prices changed. Review the updated cart and place your order again.",
      );
    const store = getDemoStore();
    const orderId = store.command(
      store.users.find((u) => u.role === "admin")!,
      {
        action: "create",
        order: {
          branch_id: cityBranch[address.city],
          district: address.district,
          food_total: quote.total,
          delivery_fee: shop.delivery_fee,
          payment: "cash",
          prep_minutes: 15,
          draft: true,
          external_reference: "Website",
          details: {
            customer_name: profile.name,
            phone: profile.phone,
            address: address.address,
            notes: [address.notes, input.notes].filter(Boolean).join("\n"),
            latitude: address.latitude,
            longitude: address.longitude,
          },
        },
      },
    ) as string;
    const order = store.orders.find((o) => o.id === orderId)!;
    order.customer_id = id;
    order.customer_order = true;
    order.items = quote.items;
    this.keys.set(key, orderId);
    return orderId;
  }
  saveMenu(input: Record<string, unknown>) {
    if (input.action === "shop") {
      const shop = this.catalog.shops.find((s) => s.city === input.city);
      if (!shop || shop.version !== input.version)
        throw new Error("Settings changed. Refresh and try again.");
      const fee = input.delivery_fee;
      if (
        fee !== null &&
        (!Number.isInteger(fee) || Number(fee) < 0 || Number(fee) > 100000)
      )
        throw new Error("Enter a valid delivery fee.");
      if (input.accepting_orders && fee === null)
        throw new Error("Set a delivery fee before opening checkout.");
      Object.assign(shop, {
        delivery_fee: fee,
        accepting_orders: !!input.accepting_orders,
        version: shop.version + 1,
      });
      return;
    }
    if (input.action === "category") {
      const category = {
        id: String(input.id),
        config: input.config,
        sort_order: Number(input.sort_order || 0),
        enabled: !!input.enabled,
      } as Catalog["categories"][number];
      if (!category.config.en || !category.config.ar)
        throw new Error("Enter English and Arabic category names.");
      const old = this.catalog.categories.findIndex(
        (c) => c.id === category.id,
      );
      if (old >= 0) this.catalog.categories[old] = category;
      else this.catalog.categories.push(category);
      return;
    }
    const old = this.catalog.items.find((i) => i.id === input.id);
    if (old && old.version !== input.version)
      throw new Error("This item changed. Refresh and try again.");
    if (input.action === "archive" || input.action === "restore") {
      if (!old) throw new Error("Item not found.");
      old.archived = input.action === "archive";
      old.version++;
      return;
    }
    const item = {
      id: String(input.id),
      category_id: String(input.category_id),
      config: input.config,
      price: Number(input.price),
      sort_order: Number(input.sort_order || 0),
      archived: false,
      version: (old?.version || 0) + 1,
    } as Catalog["items"][number];
    if (
      !item.config.en ||
      !item.config.ar ||
      !Number.isInteger(item.price) ||
      item.price < 0 ||
      item.price > 1000000
    )
      throw new Error("Enter valid bilingual item details and price.");
    if (old) Object.assign(old, item);
    else this.catalog.items.push(item);
    for (const city of ["madinah", "makkah"] as City[]) {
      const next = (
        input.availability as Record<
          City,
          { visible: boolean; available: boolean }
        >
      )[city];
      const a = this.catalog.availability.find(
        (a) => a.item_id === item.id && a.city === city,
      );
      if (a) Object.assign(a, next);
      else this.catalog.availability.push({ item_id: item.id, city, ...next });
    }
  }
}
const root = globalThis as unknown as { rusticCommerce?: DemoCommerce };
export const demoCommerce = (root.rusticCommerce ??= new DemoCommerce());
