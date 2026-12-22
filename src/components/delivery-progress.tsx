import {
  Bike,
  Check,
  CheckCheck,
  CookingPot,
  MapPin,
  Package,
  ShieldCheck,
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
}: {
  order: Pick<
    Order,
    "status" | "kitchen_status" | "arrival_confirmed_at" | "picked_up_at"
  >;
}) {
  const journey = driverJourney(order);
  return (
    <div className="delivery-journey">
      <div className="journey-heading">
        <span>Delivery journey</span>
        <strong>
          {order.status === "delivered"
            ? "All done"
            : `Step ${journey.step + 1} of ${steps.length}`}
        </strong>
      </div>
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
}
