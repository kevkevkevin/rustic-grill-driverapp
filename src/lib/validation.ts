import type { NewOrder } from "./types";

export function validateOrder(input: NewOrder) {
  if (!input || typeof input !== "object")
    throw new Error("Enter the order details.");
  if (
    !input.branch_id ||
    !input.district?.trim() ||
    input.district.length > 100
  )
    throw new Error("Select a branch and enter a district.");
  if (
    !input.details?.customer_name?.trim() ||
    input.details.customer_name.length > 150
  )
    throw new Error("Enter a customer name (up to 150 characters).");
  if (!/^\+?[\d\s()-]{8,20}$/.test(input.details.phone))
    throw new Error("Enter a valid customer phone number.");
  if (!input.details.address?.trim() || input.details.address.length > 500)
    throw new Error("Enter a delivery address (up to 500 characters).");
  if (
    (input.details.notes?.length ?? 0) > 1000 ||
    (input.external_reference?.length ?? 0) > 100
  )
    throw new Error("The notes or reference are too long.");
  if (
    !Number.isSafeInteger(input.food_total) ||
    input.food_total < 0 ||
    input.food_total > 10000000 ||
    !Number.isSafeInteger(input.delivery_fee) ||
    input.delivery_fee < 0 ||
    input.delivery_fee > 100000
  )
    throw new Error("Enter valid amounts in SAR.");
  if (!["cash", "prepaid"].includes(input.payment))
    throw new Error("Choose a payment method.");
  if (
    !Number.isInteger(input.prep_minutes) ||
    input.prep_minutes < 0 ||
    input.prep_minutes > 180
  )
    throw new Error("Preparation time must be between 0 and 180 minutes.");
  const { latitude, longitude } = input.details;
  if (
    (latitude === null) !== (longitude === null) ||
    (latitude !== null &&
      (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) ||
    (longitude !== null &&
      (!Number.isFinite(longitude) || Math.abs(longitude) > 180))
  )
    throw new Error("Enter valid latitude and longitude together.");
}
