import seed from "@/data/customer-menu-seed.json";
import type { Catalog, City, MenuItem } from "./store-types";
export const initialCatalog = () => structuredClone(seed) as unknown as Catalog;
export function menuDocument(catalog: Catalog, city: City) {
  const visible = catalog.items.filter(
    (item) =>
      !item.archived &&
      catalog.availability.some(
        (a) => a.item_id === item.id && a.city === city && a.visible,
      ),
  );
  const config = (item: MenuItem) => {
    const { branches: _branches, ...content } = item.config;
    return {
      ...content,
      id: item.id,
      price: item.price / 100,
      available:
        catalog.availability.find(
          (a) => a.item_id === item.id && a.city === city,
        )?.available ?? false,
    };
  };
  const sections = catalog.categories
    .filter((c) => c.enabled && c.id !== "offers")
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((category) => {
      const rows = visible
        .filter((i) => i.category_id === category.id)
        .sort((a, b) => a.sort_order - b.sort_order);
      if (!rows.length) return [];
      const { branches: _branches, ...base } = category.config;
      if (category.id === "drinks")
        return [
          {
            ...base,
            id: category.id,
            rows: rows.map((i) => [
              i.config.en,
              i.config.ar,
              i.price / 100,
              i.config.kcal ?? null,
              i.id,
            ]),
          },
        ];
      if (category.id === "extras") return [{ ...base, id: category.id }];
      return [{ ...base, id: category.id, items: rows.map(config) }];
    });
  const imageUrls: Record<string, string> = {};
  for (const item of visible)
    if (item.config.image_url) {
      const img = item.config.img || item.id;
      for (const key of [
        img,
        "th-" + img,
        ...[
          "fries",
          "sweet-potato",
          "mashed",
          "corn",
          "rice",
          "salad",
          "chicken",
          "bacon",
        ].map((s) => img + "-" + s),
      ])
        imageUrls[key] = item.config.image_url;
    }
  return {
    ...catalog.settings,
    sections,
    offers: visible
      .filter(
        (i) =>
          i.category_id === "offers" &&
          catalog.categories.some((c) => c.id === "offers" && c.enabled),
      )
      .map(config),
    sauces: visible
      .filter((i) => i.config.kind === "sauce")
      .map((i) => [
        i.config.en,
        i.config.ar,
        i.price / 100,
        i.config.kcal,
        i.id,
      ]),
    addons: visible
      .filter((i) => i.config.kind === "addon")
      .map((i) => [i.config.en, i.config.ar, i.price / 100, i.config.kcal]),
    imageUrls,
  };
}
