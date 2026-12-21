"use client";
import { apiRequest } from "./client-api";

export function mapsRequest<T>(
  input: object,
  signal?: AbortSignal,
): Promise<T> {
  return apiRequest<T>("/api/maps", input, signal);
}
