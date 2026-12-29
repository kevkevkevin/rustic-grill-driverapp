import { ArrowRight, Check, ChevronDown, Clock3, MapPin } from "lucide-react";
import { cityName, type Catalog, type City } from "@/lib/store-types";

function openingHours(catalog: Catalog | null, city: City): string[][] {
  const branches = catalog?.settings.branches;
  if (!branches || typeof branches !== "object") return [];
  const branch = (branches as Record<string, unknown>)[city];
  if (!branch || typeof branch !== "object" || !("hours" in branch)) return [];
  return Array.isArray(branch.hours)
    ? branch.hours.filter(
        (row): row is string[] =>
          Array.isArray(row) &&
          row.length === 3 &&
          row.every((v) => typeof v === "string"),
      )
    : [];
}

export function CustomerCityPicker({
  catalog,
  ar,
  selected,
  onSelect,
}: {
  catalog: Catalog | null;
  ar: boolean;
  selected?: City | null;
  onSelect: (city: City) => void;
}) {
  return (
    <div className="store-city-cards" dir={ar ? "rtl" : "ltr"}>
      {(["makkah", "madinah"] as const).map((city) => {
        const arabic = city === "makkah" ? "مكة المكرمة" : "المدينة المنورة";
        const hours = openingHours(catalog, city);
        return (
          <article className="store-city-card" key={city}>
            <button
              type="button"
              className="store-city-select"
              onClick={() => onSelect(city)}
              aria-label={ar ? `اختر ${arabic}` : `Choose ${cityName(city)}`}
              aria-current={selected === city ? "location" : undefined}
            >
              <span className="store-city-pin" aria-hidden="true">
                <MapPin size={24} />
              </span>
              <span className="store-city-names">
                <strong lang={ar ? "ar" : "en"}>
                  {ar ? arabic : cityName(city)}
                </strong>
                <span lang={ar ? "en" : "ar"} dir={ar ? "ltr" : "rtl"}>
                  {ar ? cityName(city) : arabic}
                </span>
              </span>
              {selected === city ? (
                <Check
                  className="store-city-check"
                  size={21}
                  aria-hidden="true"
                />
              ) : (
                <ArrowRight
                  className="store-city-arrow"
                  size={21}
                  aria-hidden="true"
                />
              )}
            </button>
            {hours.length > 0 && (
              <details className="store-city-hours">
                <summary>
                  <Clock3 size={15} aria-hidden="true" />
                  {ar ? "أوقات العمل" : "Opening hours"}
                  <ChevronDown
                    size={15}
                    className="store-hours-chevron"
                    aria-hidden="true"
                  />
                </summary>
                <dl>
                  {hours.map(([days, daysAr, time]) => (
                    <div key={days}>
                      <dt>{ar ? daysAr : days}</dt>
                      <dd dir="ltr">{time}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}
