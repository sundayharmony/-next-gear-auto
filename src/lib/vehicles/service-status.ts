/**
 * "Not in Service" vehicles: archived or sold cars that stay in the database so
 * their bookings, expenses and other financial history are never lost.
 *
 * The marker lives in the `vehicles.specs` JSON column, so no schema change is
 * needed. Staff APIs expose it as `outOfService` and strip it from `specs`.
 */

export const OUT_OF_SERVICE_KEY = "outOfService";

export interface OutOfServiceInfo {
  status: "archived" | "sold";
  /** Day the vehicle left service (YYYY-MM-DD); the sale date when sold. */
  date: string;
  salePrice?: number;
}

type MaybeOutOfService = { outOfService?: OutOfServiceInfo | null };

function asSpecs(specs: unknown): Record<string, unknown> {
  return specs && typeof specs === "object" && !Array.isArray(specs)
    ? (specs as Record<string, unknown>)
    : {};
}

export function readOutOfService(specs: unknown): OutOfServiceInfo | null {
  const raw = asSpecs(specs)[OUT_OF_SERVICE_KEY];
  if (!raw || typeof raw !== "object") return null;
  const info = raw as Record<string, unknown>;
  if (info.status !== "archived" && info.status !== "sold") return null;
  const salePrice = Number(info.salePrice);
  return {
    status: info.status,
    date: typeof info.date === "string" ? info.date : "",
    ...(info.status === "sold" && Number.isFinite(salePrice) && salePrice > 0 ? { salePrice } : {}),
  };
}

/** Specs without the marker, for anything that shows or edits real specs. */
export function stripOutOfService(specs: unknown): Record<string, unknown> {
  const { [OUT_OF_SERVICE_KEY]: _marker, ...rest } = asSpecs(specs);
  return rest;
}

/** Specs with the marker replaced; pass null to return the vehicle to service. */
export function withOutOfService(specs: unknown, info: OutOfServiceInfo | null): Record<string, unknown> {
  const rest = stripOutOfService(specs);
  return info ? { ...rest, [OUT_OF_SERVICE_KEY]: info } : rest;
}

export function isInService(vehicle: MaybeOutOfService): boolean {
  return !vehicle.outOfService;
}

export function outOfServiceLabel(info: OutOfServiceInfo): string {
  return info.status === "sold" ? "Sold" : "Archived";
}

/** Loan payments stop on the sale date. An archived car can still have a loan, so those continue. */
export function financingEndDate(info: OutOfServiceInfo | null | undefined): string | null {
  return info?.status === "sold" && info.date ? info.date : null;
}

/** Whether the vehicle was part of the fleet at any point on or after `from` (YYYY-MM-DD). */
export function wasInServiceSince(vehicle: MaybeOutOfService, from: string): boolean {
  return !vehicle.outOfService || vehicle.outOfService.date >= from;
}
