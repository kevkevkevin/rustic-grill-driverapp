import test from "node:test";
import assert from "node:assert/strict";
import { initialCatalog, menuDocument } from "../src/lib/menu-catalog";
import { quoteCart } from "../src/lib/store-validation";
test("city catalog preserves the supplied menu and supports branch visibility, dynamic offers and orderable drinks", () => {
  const catalog = initialCatalog();
  const madinah = menuDocument(catalog, "madinah");
  assert.equal(
    madinah.sections.some((s) => s.id === "breakfast"),
    false,
  );
  assert.equal(madinah.offers.length, 2);
  const breakfast = catalog.availability.find(
    (a) => a.item_id === "offer-1" && a.city === "makkah",
  )!;
  breakfast.visible = true;
  const makkah = menuDocument(catalog, "makkah");
  assert.equal(makkah.offers.length, 3);
  assert.equal(
    "branches" in makkah.offers.find((o) => o.id === "offer-1")!,
    false,
    "database availability replaces the old static hidden rule",
  );
  const hidden = catalog.availability.find(
    (a) => a.item_id === "juicy-lucy" && a.city === "makkah",
  )!;
  hidden.visible = false;
  assert.equal(
    (
      menuDocument(catalog, "makkah").sections.find(
        (s) => s.id === "burgers",
      ) as unknown as { items: { id: string }[] }
    ).items.some((i) => i.id === "juicy-lucy"),
    false,
  );
  const drinks = madinah.sections.find((s) => s.id === "drinks") as unknown as {
    rows: unknown[][];
  };
  assert.equal(drinks.rows[0][4], "drink-0");
  assert.equal(
    quoteCart(catalog, "madinah", [
      { key: "drink", item_id: "drink-0", quantity: 1, extras: [] },
    ]).total,
    1800,
  );
  assert.throws(
    () =>
      quoteCart(catalog, "madinah", [
        {
          key: "bad",
          item_id: "rustic-fries",
          quantity: 1,
          side: "corn",
          extras: [],
        },
      ]),
    /valid option/,
  );
});
