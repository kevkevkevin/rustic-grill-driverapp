// Import the user-supplied, reviewed static menu. No network access or credentials.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const source = process.argv[2];
if (!source)
  throw new Error("Pass the extracted Rustic-Grill-Menu-HTML folder.");
const target = path.resolve("public/customer-menu");
if (fs.existsSync(path.join(target, "js/store-loader.js")))
  throw new Error(
    "The approved menu is already imported. Preserve the integration scripts; edit menu content through the admin dashboard.",
  );
fs.mkdirSync(target, { recursive: true });
fs.cpSync(source, target, { recursive: true });
const context = vm.createContext(
  { window: {} },
  { codeGeneration: { strings: false, wasm: false } },
);
vm.runInContext(
  fs.readFileSync(path.join(source, "js/menu.js"), "utf8"),
  context,
  { timeout: 1000 },
);
const original = JSON.parse(JSON.stringify(context.window.MENU));
const categories = [],
  items = [],
  availability = [];
const add = (id, category, config, index, branches) => {
  items.push({
    id,
    category_id: category,
    config,
    price: Math.round(config.price * 100),
    sort_order: index,
    archived: false,
    version: 1,
  });
  for (const city of ["madinah", "makkah"])
    availability.push({
      item_id: id,
      city,
      visible: !branches || branches.includes(city),
      available: true,
    });
};
for (const [index, section] of original.sections.entries()) {
  const { items: dishes, rows, ...config } = section;
  categories.push({ id: section.id, config, sort_order: index, enabled: true });
  if (dishes)
    for (const [n, item] of dishes.entries())
      add(item.img, section.id, item, n, section.branches);
  if (section.list === "drinks")
    for (const [n, row] of section.rows.entries())
      add(
        "drink-" + n,
        section.id,
        {
          en: row[0],
          ar: row[1],
          price: row[2],
          kcal: row[3],
          img: "drinks",
          kind: "drink",
        },
        n,
        section.branches,
      );
}
for (const [kind, rows] of [
  ["sauce", original.sauces],
  ["addon", original.addons],
])
  for (const [n, row] of rows.entries())
    add(
      kind + "-" + n,
      "extras",
      {
        en: row[0],
        ar: row[1],
        price: row[2],
        kcal: row[3],
        img: kind === "sauce" ? "side-fries" : "side-bacon",
        kind,
      },
      n,
      undefined,
    );
categories.push({
  id: "offers",
  config: { en: "Offers", ar: "العروض" },
  sort_order: -1,
  enabled: true,
});
for (const [n, offer] of original.offers.entries())
  add(
    "offer-" + n,
    "offers",
    {
      ...offer,
      img: offer.imgs[0],
      den: offer.sen,
      dar: offer.sar,
      kind: "offer",
    },
    n,
    offer.branches,
  );
const {
  sections: _sections,
  offers: _offers,
  sauces: _sauces,
  addons: _addons,
  ...settings
} = original;
const catalog = {
  settings,
  categories,
  items,
  availability,
  shops: ["madinah", "makkah"].map((city) => ({
    city,
    delivery_fee: null,
    accepting_orders: false,
    version: 1,
  })),
};
fs.mkdirSync("src/data", { recursive: true });
fs.writeFileSync(
  "src/data/customer-menu-seed.json",
  JSON.stringify(catalog, null, 2) + "\n",
);
let app = fs.readFileSync(path.join(target, "js/app.js"), "utf8");
app = app.replace(
  "const rest = () => {",
  "const rest = () => {\n    if (window.parent !== window) return;",
);
app = app.replace(
  'const h = location.hash.slice(1),\n    b = M.branches[h] ? h : keep("rg-branch");',
  'const h = location.hash.slice(1),\n    b = new URLSearchParams(location.search).has("choose") ? null : M.branches[h] ? h : keep("rg-branch");',
);
const bridge = `
  // Same-origin integration with the customer cart. Original menu rendering is preserved.
  const notifyStore = () => {
    const item = S && !S.list ? S.items[Ks[S.id] || 0] : null;
    parent.postMessage({type:'rustic:menu',city:B,language:L,item_id:item?.id||null,side:item?(Sd[item.img]||item.side||null):null,category:S?.id||null},location.origin);
  };
  addEventListener('click',()=>setTimeout(notifyStore,60));
  main.addEventListener('scroll',()=>{clearTimeout(window.rusticBridgeTimer);window.rusticBridgeTimer=setTimeout(notifyStore,150);},{passive:true});
  addEventListener('hashchange',()=>setTimeout(notifyStore,60));
  setTimeout(notifyStore,100);
`;
app = app.trimEnd().replace(/}\s*$/, bridge + "\n}\n");
fs.writeFileSync(path.join(target, "js/app.js"), app);
for (const name of ["index.html", "madinah.html", "makkah.html"]) {
  let html = fs.readFileSync(path.join(target, name), "utf8");
  html = html
    .replace("Choose this iPad’s branch", "Choose your city")
    .replace("اختر فرع هذا الآيباد", "اختر مدينتك");
  html = html.replace(
    '<script src="js/menu.js"></script><script src="js/app.js"></script>',
    '<script src="js/store-loader.js"></script>',
  );
  fs.writeFileSync(path.join(target, name), html);
}
console.log(
  JSON.stringify({
    categories: categories.length,
    items: items.length,
    importedImages: fs.readdirSync(path.join(target, "img")).length,
  }),
);
