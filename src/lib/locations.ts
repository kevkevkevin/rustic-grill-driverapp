import type { Branch } from "./types";

export const BRANCH_LOCATIONS: Branch[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Madinah",
    district: "Madinah",
    address: "Madinah, Saudi Arabia",
    latitude: 24.48851729676658,
    longitude: 39.5838065382131,
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    name: "Makkah",
    district: "Makkah",
    address: "Makkah, Saudi Arabia",
    latitude: 21.35951433484116,
    longitude: 39.8759662541971,
  },
];

export function branchCoordinates(branch?: Branch) {
  if (!branch) return null;
  const location =
    Number.isFinite(branch.latitude) && Number.isFinite(branch.longitude)
      ? branch
      : BRANCH_LOCATIONS.find((b) => b.id === branch.id);
  if (location?.latitude == null || location.longitude == null) return null;
  return { latitude: location.latitude, longitude: location.longitude };
}

export function navigationUrl(latitude: number, longitude: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}

export function branchNavigationUrl(branch?: Branch) {
  const coordinates = branchCoordinates(branch);
  return coordinates
    ? navigationUrl(coordinates.latitude, coordinates.longitude)
    : null;
}
