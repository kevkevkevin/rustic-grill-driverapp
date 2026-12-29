import {
  itemAvailable,
  type Catalog,
  type CartLine,
  type City,
  type OrderItem,
} from "./store-types";
export function quoteCart(catalog: Catalog, city: City, lines: CartLine[]) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 40)
    throw new Error("Choose 1 to 40 cart items.");
  const names = catalog.settings.sideNames as Record<string, [string, string]>;
  const items: OrderItem[] = lines.map((line) => {
    const item = catalog.items.find((i) => i.id === line.item_id);
    if (!item || !itemAvailable(catalog, item, city))
      throw new Error(
        "An item is unavailable in this city. Refresh your cart.",
      );
    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 20
    )
      throw new Error("Choose a quantity from 1 to 20.");
    const options: { en: string; ar: string; price: number }[] = [];
    if (item.config.opts) {
      const choice = item.config.opts.find((o) => o.img === line.side);
      if (!choice) throw new Error("Choose a valid option for this dish.");
      options.push({ ...choice, price: 0 });
    } else if (item.config.side) {
      if (
        !line.side ||
        !names[line.side] ||
        (item.config.side === "salad" && line.side !== "salad")
      )
        throw new Error("Choose a valid included side.");
      options.push({
        en: names[line.side][0],
        ar: names[line.side][1],
        price: 0,
      });
    }
    if (item.config.choose && !item.config.opts) {
      const choice = item.config.choose.find((c) => c[0] === line.choice);
      if (!choice) throw new Error("Choose an option for this dish.");
      options.push({ en: choice[0], ar: choice[1], price: 0 });
    }
    if (
      !Array.isArray(line.extras) ||
      line.extras.length > 10 ||
      new Set(line.extras).size !== line.extras.length
    )
      throw new Error("Choose each extra once, up to 10 extras.");
    for (const id of line.extras) {
      const extra = catalog.items.find((i) => i.id === id);
      if (
        !extra ||
        !["sauce", "addon"].includes(extra.config.kind || "") ||
        !itemAvailable(catalog, extra, city)
      )
        throw new Error("An extra is unavailable. Refresh your cart.");
      options.push({
        en: extra.config.en,
        ar: extra.config.ar,
        price: extra.price,
      });
    }
    return {
      item_id: item.id,
      name: item.config.en,
      name_ar: item.config.ar,
      quantity: line.quantity,
      unit_price: item.price + options.reduce((s, o) => s + o.price, 0),
      options,
      image:
        item.config.image_url || `/customer-menu/img/${item.config.img}.webp`,
    };
  });
  const total = items.reduce(
    (sum, item) => sum + item.unit_price * item.quantity,
    0,
  );
  if (total > 10000000) throw new Error("Check your order total.");
  return { items, total };
}
export function validCustomer(value: unknown) {
  const p = value as Record<string, unknown>;
  return (
    !!p &&
    typeof p.name === "string" &&
    p.name.trim().length > 0 &&
    p.name.length <= 150 &&
    typeof p.phone === "string" &&
    /^\+?[0-9 ()-]{8,20}$/.test(p.phone) &&
    ["madinah", "makkah"].includes(String(p.city))
  );
}
