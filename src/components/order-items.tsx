import type { OrderItem } from "@/lib/store-types";
import { money } from "@/lib/types";
export function OrderItemsList({
  items,
  showPrices = true,
}: {
  items?: OrderItem[];
  showPrices?: boolean;
}) {
  if (!items?.length) return null;
  return (
    <section className="order-food-items" aria-label="Ordered items">
      <h3>Ordered items</h3>
      {items.map((item, n) => (
        <div key={n}>
          <strong>
            {item.quantity} × {item.name}
          </strong>
          {showPrices && (
            <span>SAR {money(item.unit_price * item.quantity, true)}</span>
          )}
          <small lang="ar" dir="rtl">
            {item.name_ar}
          </small>
          {item.options.length > 0 && (
            <p>{item.options.map((o) => o.en).join(" · ")}</p>
          )}
        </div>
      ))}
    </section>
  );
}
