import {
  Bike,
  Check,
  CheckCheck,
  CookingPot,
  MapPin,
  Package,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import { driverJourney } from "@/lib/driver-flow";
import type { Order } from "@/lib/types";

const steps = [
  { label: "Accepted", icon: ShieldCheck },
  { label: "At restaurant", icon: MapPin },
  { label: "Preparing food", icon: CookingPot },
  { label: "Food collected", icon: Package },
  { label: "On the way", icon: Bike },
  { label: "Delivered", icon: CheckCheck },
];

export function DeliveryProgress({
  order,
  compact = false,
}: {
  order: Pick<
    Order,
    "status" | "kitchen_status" | "arrival_confirmed_at" | "picked_up_at"
  >;
  compact?: boolean;
}) {
  const journey = driverJourney(order);
  const progress = (
    <div className={`delivery-journey ${compact ? "compact" : ""}`}>
      {!compact && (
        <div className="journey-heading">
          <span>Delivery journey</span>
          <strong>
            {order.status === "delivered"
              ? "All done"
              : `Step ${journey.step + 1} of ${steps.length}`}
          </strong>
        </div>
      )}
      <ol className="journey-steps" aria-label="Delivery progress">
        {steps.map(({ label, icon: Icon }, i) => {
          const done = order.status === "delivered" || i < journey.step;
          const current = !done && i === journey.step;
          return (
            <li
              key={label}
              className={done ? "done" : current ? "current" : "upcoming"}
              aria-current={current ? "step" : undefined}
            >
              <span className="journey-node" aria-hidden="true">
                {done ? <Check size={17} /> : <Icon size={17} />}
              </span>
              <span>
                {label}
                <small>
                  {done ? "Complete" : current ? "Current step" : "Coming next"}
                </small>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
  return compact ? (
    <details className="driver-journey-compact">
      <summary>
        <span>Delivery progress</span>
        <strong>
          {order.status === "delivered"
            ? "Complete"
            : `${journey.step + 1} / ${steps.length}`}
        </strong>
        <ChevronDown size={16} />
      </summary>
      {progress}
    </details>
  ) : (
    progress
  );
}
