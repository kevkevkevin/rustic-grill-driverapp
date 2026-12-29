"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Plus,
  ImagePlus,
  Search,
  LoaderCircle,
  Archive,
  RotateCcw,
  UtensilsCrossed,
} from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import { getBrowserClient } from "@/lib/supabase";
import {
  cityName,
  itemImage,
  type Catalog,
  type MenuItem,
  type MenuCategory,
  type City,
  type Shop,
} from "@/lib/store-types";
import { money } from "@/lib/types";

export function AdminMenu() {
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("all"),
    [archived, setArchived] = useState(false),
    [editing, setEditing] = useState<MenuItem | null>(null);
  const refresh = async () => {
    try {
      setCatalog(await apiRequest<Catalog>("/api/store/admin"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Menu unavailable.");
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  const save = async (input: object) => {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/store/admin", input);
      await refresh();
      setNotice("Saved. The customer menu now uses these settings.");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!catalog)
    return (
      <section className="panel menu-admin-loading">
        {error || "Loading your menu…"}
      </section>
    );
  const shown = catalog.items.filter(
    (i) =>
      i.archived === archived &&
      (category === "all" || i.category_id === category) &&
      `${i.config.en} ${i.config.ar}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="menu-admin">
      {error && (
        <p className="menu-admin-alert error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="menu-admin-alert" role="status">
          {notice}
        </p>
      )}
      <div className="menu-shop-grid">
        {catalog.shops.map((shop) => (
          <ShopSettings
            key={shop.city + shop.version}
            shop={shop}
            busy={busy}
            save={save}
          />
        ))}
      </div>
      <section className="panel">
        <div className="panel-header">
          <h2>
            <UtensilsCrossed size={18} /> Customer menu
          </h2>
          <button
            className="btn primary"
            onClick={() => {
              const id = "item-" + crypto.randomUUID();
              setEditing({
                id,
                category_id:
                  catalog.categories.find(
                    (c) => !["offers", "extras", "drinks"].includes(c.id),
                  )?.id || "starters",
                config: {
                  en: "",
                  ar: "",
                  img: id,
                  image_url: "/customer-menu/img/tenders.webp",
                },
                price: 0,
                sort_order: 100,
                archived: false,
                version: 0,
              });
            }}
          >
            <Plus size={16} /> Add item
          </button>
        </div>
        <div className="menu-admin-toolbar">
          <label className="search-input">
            <Search size={17} />
            <input
              aria-label="Search menu"
              placeholder="Search dishes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Menu category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All categories</option>
            {catalog.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.config.en}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />{" "}
            Archived
          </label>
        </div>
        <div className="menu-product-grid">
          {shown.map((item) => (
            <article className="menu-product-card" key={item.id}>
              <img src={itemImage(item)} alt={item.config.en} />
              <div>
                <small>
                  {
                    catalog.categories.find((c) => c.id === item.category_id)
                      ?.config.en
                  }
                </small>
                <h3>{item.config.en}</h3>
                <p lang="ar" dir="rtl">
                  {item.config.ar}
                </p>
                <strong>SAR {money(item.price, true)}</strong>
                <div className="menu-branch-chips">
                  {(["madinah", "makkah"] as City[]).map((city) => {
                    const a = catalog.availability.find(
                      (a) => a.item_id === item.id && a.city === city,
                    );
                    return (
                      <span
                        key={city}
                        className={a?.visible && a.available ? "available" : ""}
                      >
                        {cityName(city)} ·{" "}
                        {a?.visible
                          ? a.available
                            ? "Available"
                            : "Sold out"
                          : "Hidden"}
                      </span>
                    );
                  })}
                </div>
                <div className="menu-card-actions">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => setEditing(structuredClone(item))}
                  >
                    Edit
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void save({
                        action: item.archived ? "restore" : "archive",
                        id: item.id,
                        version: item.version,
                      })
                    }
                  >
                    {item.archived ? (
                      <RotateCcw size={14} />
                    ) : (
                      <Archive size={14} />
                    )}{" "}
                    {item.archived ? "Restore" : "Archive"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
        {!shown.length && (
          <p className="menu-admin-empty">No items match these filters.</p>
        )}
      </section>
      <details className="panel menu-categories">
        <summary>Manage categories</summary>
        <p>
          Category visibility controls every item in that category. Item
          availability is configured separately for each city.
        </p>
        {catalog.categories.map((c) => (
          <CategorySettings
            key={c.id + JSON.stringify(c.config)}
            category={c}
            save={save}
            busy={busy}
          />
        ))}
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            void save({
              action: "category",
              id: "category-" + crypto.randomUUID().slice(0, 8),
              config: {
                en: "New category",
                ar: "قسم جديد",
                bg: "kraft",
                icon: "0-4",
                hero: "tenders",
              },
              sort_order: 100,
              enabled: false,
            })
          }
        >
          <Plus size={15} /> Add category
        </button>
      </details>
      {editing && (
        <MenuEditor
          key={editing.id}
          item={editing}
          catalog={catalog}
          busy={busy}
          save={save}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
function ShopSettings({
  shop,
  busy,
  save,
}: {
  shop: Shop;
  busy: boolean;
  save: (input: object) => Promise<boolean>;
}) {
  const [fee, setFee] = useState(
      shop.delivery_fee === null ? "" : String(shop.delivery_fee / 100),
    ),
    [open, setOpen] = useState(shop.accepting_orders);
  return (
    <form
      className="panel menu-shop"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          action: "shop",
          city: shop.city,
          version: shop.version,
          delivery_fee:
            fee.trim() === "" ? null : Math.round(Number(fee) * 100),
          accepting_orders: open,
        });
      }}
    >
      <h2>{cityName(shop.city)}</h2>
      <span
        className={`menu-shop-status ${shop.accepting_orders ? "open" : ""}`}
      >
        {shop.accepting_orders ? "Checkout open" : "Checkout closed"}
      </span>
      <label>
        Delivery fee (SAR)
        <input
          type="number"
          min="0"
          max="1000"
          step="0.01"
          value={fee}
          onChange={(e) => {
            setFee(e.target.value);
            if (e.target.value === "") setOpen(false);
          }}
          placeholder="Set a city delivery fee"
        />
      </label>
      <label className="menu-check">
        <input
          type="checkbox"
          checked={open}
          disabled={!fee.trim()}
          onChange={(e) => setOpen(e.target.checked)}
        />{" "}
        Accept online orders
      </label>
      <small>City fee applies until delivery zones are configured.</small>
      <button className="btn primary" disabled={busy}>
        Save {cityName(shop.city)} settings
      </button>
    </form>
  );
}
function CategorySettings({
  category,
  save,
  busy,
}: {
  category: MenuCategory;
  save: (input: object) => Promise<boolean>;
  busy: boolean;
}) {
  const [en, setEn] = useState(category.config.en),
    [ar, setAr] = useState(category.config.ar),
    [enabled, setEnabled] = useState(category.enabled),
    [sort, setSort] = useState(category.sort_order);
  return (
    <form
      className="menu-category-row"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          action: "category",
          id: category.id,
          config: { ...category.config, en, ar },
          sort_order: sort,
          enabled,
        });
      }}
    >
      <input
        aria-label={`${category.id} English name`}
        value={en}
        onChange={(e) => setEn(e.target.value)}
        required
      />
      <input
        aria-label={`${category.id} Arabic name`}
        value={ar}
        onChange={(e) => setAr(e.target.value)}
        required
        lang="ar"
        dir="rtl"
      />
      <input
        aria-label={`${category.id} display order`}
        type="number"
        value={sort}
        onChange={(e) => setSort(Number(e.target.value))}
      />
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />{" "}
        Visible
      </label>
      <button className="btn" disabled={busy}>
        Save category
      </button>
    </form>
  );
}
function MenuEditor({
  item,
  catalog,
  busy,
  save,
  onClose,
}: {
  item: MenuItem;
  catalog: Catalog;
  busy: boolean;
  save: (input: object) => Promise<boolean>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(item),
    [price, setPrice] = useState(String(item.price / 100)),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState("");
  const [availability, setAvailability] = useState(
    Object.fromEntries(
      (["madinah", "makkah"] as City[]).map((city) => {
        const old = catalog.availability.find(
          (a) => a.item_id === item.id && a.city === city,
        );
        return [
          city,
          { visible: old?.visible ?? true, available: old?.available ?? true },
        ];
      }),
    ) as Record<City, { visible: boolean; available: boolean }>,
  );
  const [choices, setChoices] = useState(
    item.config.choose?.map((c) => `${c[0]} | ${c[1]}`).join("\n") || "",
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const config = (key: string, value: unknown) =>
    setDraft((d) => ({ ...d, config: { ...d.config, [key]: value } }));
  const upload = async (file: File) => {
    setUploading(true);
    setError("");
    try {
      const db = getBrowserClient();
      const session = db ? (await db.auth.getSession()).data.session : null;
      const headers: Record<string, string> = session
        ? { Authorization: `Bearer ${session.access_token}` }
        : { "x-demo-user": sessionStorage.getItem("rustic-demo-user") || "" };
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/store/image", {
        method: "POST",
        headers,
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      config("image_url", data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = structuredClone(draft);
    if (!next.config.opts) {
      if (choices.trim())
        next.config.choose = choices
          .trim()
          .split("\n")
          .map((line) => {
            const [a, b] = line.split("|").map((s) => s.trim());
            return [a, b || a, null];
          });
      else delete next.config.choose;
    }
    if (next.category_id === "offers") {
      next.config.kind = "offer";
      next.config.art = next.config.art || "words";
      next.config.words =
        next.config.words || next.config.en.split(" ").slice(0, 2);
      next.config.imgs = next.config.imgs || [next.config.img];
      next.config.sen = next.config.den;
      next.config.sar = next.config.dar;
      next.config.bg = next.config.bg || "red";
    }
    if (
      await save({
        ...next,
        action: "item",
        price: Math.round(Number(price) * 100),
        availability,
      })
    )
      onClose();
  };
  return (
    <dialog
      ref={dialog}
      className="menu-edit-dialog"
      aria-labelledby="edit-menu-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy && !uploading) onClose();
      }}
    >
      <form onSubmit={submit}>
        <div className="menu-editor-heading">
          <h2 id="edit-menu-title">
            {item.version ? "Edit menu item" : "Add menu item"}
          </h2>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="menu-editor-image">
          <img src={itemImage(draft)} alt="Menu photo preview" />
          <button
            type="button"
            className="btn"
            disabled={uploading || busy}
            onClick={() => photoInput.current?.click()}
          >
            <ImagePlus size={17} />
            {uploading ? "Uploading…" : "Change photo"}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
            hidden
          />
          <small>JPG, PNG or WebP · up to 5 MB</small>
        </div>
        <div className="menu-form-grid">
          <label>
            English name
            <input
              value={draft.config.en}
              onChange={(e) => config("en", e.target.value)}
              required
              maxLength={150}
            />
          </label>
          <label>
            Arabic name
            <input
              value={draft.config.ar}
              onChange={(e) => config("ar", e.target.value)}
              required
              maxLength={150}
              lang="ar"
              dir="rtl"
            />
          </label>
          <label>
            Category
            <select
              value={draft.category_id}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  category_id: e.target.value,
                  config: {
                    ...d.config,
                    ...(e.target.value === "drinks" ? { kind: "drink" } : {}),
                  },
                }))
              }
            >
              {catalog.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.config.en}
                </option>
              ))}
            </select>
          </label>
          <label>
            Price (SAR)
            <input
              type="number"
              value={price}
              min="0"
              max="10000"
              step="0.01"
              required
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <label>
            English description
            <textarea
              value={draft.config.den || ""}
              onChange={(e) => config("den", e.target.value)}
              maxLength={1000}
            />
          </label>
          <label>
            Arabic description
            <textarea
              value={draft.config.dar || ""}
              onChange={(e) => config("dar", e.target.value)}
              maxLength={1000}
              lang="ar"
              dir="rtl"
            />
          </label>
          <label>
            Calories
            <input
              type="number"
              min="0"
              value={draft.config.kcal ?? ""}
              onChange={(e) =>
                config(
                  "kcal",
                  e.target.value === "" ? null : Number(e.target.value),
                )
              }
            />
          </label>
          <label>
            Display order
            <input
              type="number"
              value={draft.sort_order}
              onChange={(e) =>
                setDraft((d) => ({ ...d, sort_order: Number(e.target.value) }))
              }
            />
          </label>
          {!draft.config.opts && (
            <>
              <label>
                Included side
                <select
                  value={draft.config.side || ""}
                  onChange={(e) => config("side", e.target.value || null)}
                >
                  <option value="">None</option>
                  {Object.entries(
                    catalog.settings.sideNames as Record<
                      string,
                      [string, string]
                    >,
                  ).map(([id, names]) => (
                    <option key={id} value={id}>
                      {names[0]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Choice options (English | Arabic, one per line)
                <textarea
                  value={choices}
                  onChange={(e) => setChoices(e.target.value)}
                  placeholder="Option name | اسم الخيار"
                />
              </label>
            </>
          )}
          {draft.category_id === "extras" && (
            <label>
              Extra type
              <select
                value={draft.config.kind || "addon"}
                onChange={(e) => config("kind", e.target.value)}
              >
                <option value="addon">Add-on</option>
                <option value="sauce">Sauce</option>
              </select>
            </label>
          )}
          <fieldset className="menu-allergens">
            <legend>Allergens</legend>
            {Object.entries(
              catalog.settings.allergens as Record<string, string[]>,
            ).map(([key, a]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={((draft.config.al || []) as string[]).includes(key)}
                  onChange={(e) =>
                    config(
                      "al",
                      e.target.checked
                        ? [...((draft.config.al || []) as string[]), key]
                        : ((draft.config.al || []) as string[]).filter(
                            (k) => k !== key,
                          ),
                    )
                  }
                />
                {a[1]}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="menu-availability-editor">
          {(["madinah", "makkah"] as City[]).map((city) => (
            <fieldset key={city}>
              <legend>{cityName(city)}</legend>
              <label>
                <input
                  type="checkbox"
                  checked={availability[city].visible}
                  onChange={(e) =>
                    setAvailability((a) => ({
                      ...a,
                      [city]: { ...a[city], visible: e.target.checked },
                    }))
                  }
                />{" "}
                Show on menu
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={availability[city].available}
                  onChange={(e) =>
                    setAvailability((a) => ({
                      ...a,
                      [city]: { ...a[city], available: e.target.checked },
                    }))
                  }
                />{" "}
                Available to order
              </label>
            </fieldset>
          ))}
        </div>
        <button className="btn primary" disabled={busy || uploading}>
          {busy ? <LoaderCircle className="spin" size={16} /> : null} Save item
        </button>
      </form>
    </dialog>
  );
}
