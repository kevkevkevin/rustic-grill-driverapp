import { MapPin, Navigation } from "lucide-react";
import type { Branch } from "@/lib/types";
import { BRANCH_LOCATIONS, branchNavigationUrl } from "@/lib/locations";

export function CoverageMap({
  branches = BRANCH_LOCATIONS,
}: {
  branches?: Branch[];
}) {
  return (
    <div className="branch-locations" aria-label="Restaurant pickup locations">
      {branches.map((branch) => {
        const href = branchNavigationUrl(branch);
        return (
          <div className="branch-location" key={branch.id}>
            <span className="location-marker">
              <MapPin size={21} />
            </span>
            <div>
              <strong>{branch.name}</strong>
              <span>Rustic Grill pickup</span>
            </div>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                aria-label={`Navigate to Rustic Grill ${branch.name}`}
              >
                <Navigation size={18} />
                <span>Directions</span>
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
