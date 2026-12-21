import type { PublicVehicleJson } from "@/lib/vehicles/public-vehicle-fields";

/** Lowest and highest daily rate customers can book now; falls back to listed cars if none are available. */
export function getDailyRateRange(
  vehicles: Pick<PublicVehicleJson, "dailyRate" | "isAvailable">[]
): { min: number; max: number } | null {
  const priced = vehicles.filter((v) => Number.isFinite(v.dailyRate) && v.dailyRate > 0);
  const available = priced.filter((v) => v.isAvailable);
  const rates = (available.length > 0 ? available : priced).map((v) => v.dailyRate);
  return rates.length > 0 ? { min: Math.min(...rates), max: Math.max(...rates) } : null;
}

/** 35 for whole dollars, 49.99 otherwise. */
export function formatDailyRate(rate: number): string {
  const safe = Number.isFinite(rate) ? rate : 0;
  return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
}
