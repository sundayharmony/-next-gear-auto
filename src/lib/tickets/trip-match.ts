/**
 * Finds the trip a ticket belongs to: plate -> fleet vehicle, then the website booking or
 * Turo trip on that vehicle covering the violation date (and time, when the notice has one).
 * It only links when exactly one trip fits; otherwise it explains and lists near misses
 * (cancelled or unconfirmed bookings, manual blocks, trips just before or after).
 */
import { normalizePlate } from "@/lib/tickets/notice-import";

export type TripKind = "booking" | "turo" | "block";

export interface TripCandidate {
  kind: TripKind;
  id: string;
  vehicleId: string | null;
  vehicleName: string;
  /** Who had the car (customer name, Turo guest, or block reason). */
  label: string;
  customerId: string | null;
  start: string;
  end: string;
  /** HH:MM (24h) or null. */
  startTime: string | null;
  endTime: string | null;
  /** live = confirmed/active/completed booking or active Turo trip. */
  state: "live" | "unconfirmed" | "cancelled" | "block";
  status: string;
}

export interface FleetVehicle {
  id: string;
  name: string;
  plate: string;
}

export interface NearMiss {
  trip: TripCandidate;
  reason: string;
}

export type MatchStatus = "matched" | "ambiguous" | "no_trip" | "no_plate" | "unknown_plate" | "no_date";

export interface TripMatch {
  status: MatchStatus;
  /** Human sentence explaining the result. */
  message: string;
  vehicleId: string | null;
  match: TripCandidate | null;
  /** Equally good options when status is ambiguous / no_plate / unknown_plate. */
  candidates: TripCandidate[];
  nearMisses: NearMiss[];
}

/** "14:05", "2:05 PM", "8:00am", "14:05:00" -> "HH:MM" (24h), else null. */
export function parseTimeTo24h(raw: string | null | undefined): string | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([AaPp])?\.?\s*[Mm]?\.?\s*$/.exec(raw ?? "");
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (m[3]) {
    const pm = m[3].toLowerCase() === "p";
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  } else if (m[2] === undefined) return null;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

const covers = (t: TripCandidate, date: string) => t.start <= date && date <= t.end;

/** False when the ticket time falls before pickup on the first day or after return on the last day. */
function timeFits(t: TripCandidate, date: string, time: string | null): boolean {
  if (!time) return true;
  if (date === t.start && t.startTime && time < t.startTime) return false;
  if (date === t.end && t.endTime && time > t.endTime) return false;
  return true;
}

/** Fleet vehicle for a plate; tolerates one misread character (scan OCR). */
export function findVehicleByPlate(
  plate: string,
  vehicles: FleetVehicle[],
): { vehicle: FleetVehicle; exact: boolean } | null {
  const p = normalizePlate(plate);
  if (!p) return null;
  const exact = vehicles.find((v) => normalizePlate(v.plate) === p);
  if (exact) return { vehicle: exact, exact: true };
  const close = vehicles.filter((v) => {
    const q = normalizePlate(v.plate);
    if (q.length !== p.length) return false;
    let diff = 0;
    for (let i = 0; i < q.length; i++) if (q[i] !== p[i]) diff++;
    return diff === 1;
  });
  return close.length === 1 ? { vehicle: close[0], exact: false } : null;
}

const fmt = (t: TripCandidate) => `${t.label} (${t.start} → ${t.end})`;

export function matchTicketToTrip(
  ticket: { plate: string; violationDate: string; violationTime?: string | null },
  vehicles: FleetVehicle[],
  trips: TripCandidate[],
): TripMatch {
  const date = (ticket.violationDate || "").slice(0, 10);
  const time = parseTimeTo24h(ticket.violationTime);
  const empty = { match: null, candidates: [] as TripCandidate[], nearMisses: [] as NearMiss[] };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { status: "no_date", message: "No violation date on the notice, so no trip could be matched.", vehicleId: null, ...empty };
  }

  const live = trips.filter((t) => t.state === "live");
  const fleetWide = live.filter((t) => covers(t, date) && timeFits(t, date, time));
  const found = ticket.plate ? findVehicleByPlate(ticket.plate, vehicles) : null;

  if (!ticket.plate) {
    return {
      status: "no_plate",
      message: fleetWide.length
        ? `No plate on the notice. ${fleetWide.length} trip${fleetWide.length > 1 ? "s were" : " was"} out on ${date}; pick the right one.`
        : `No plate on the notice and no trips were out on ${date}.`,
      vehicleId: null,
      ...empty,
      candidates: fleetWide,
    };
  }
  if (!found) {
    return {
      status: "unknown_plate",
      message: `Plate ${normalizePlate(ticket.plate)} is not on any fleet vehicle. Check the plate, or pick a trip.`,
      vehicleId: null,
      ...empty,
      candidates: fleetWide,
    };
  }

  const vehicle = found.vehicle;
  const plateNote = found.exact ? "" : ` (plate read as ${normalizePlate(ticket.plate)}, closest fleet plate ${normalizePlate(vehicle.plate)})`;
  const onCar = trips.filter((t) => t.vehicleId === vehicle.id);
  const hits = onCar.filter((t) => t.state === "live" && covers(t, date) && timeFits(t, date, time));

  if (hits.length === 1) {
    return {
      status: "matched",
      message: `Matched to ${fmt(hits[0])} on ${vehicle.name}${plateNote}.`,
      vehicleId: vehicle.id,
      match: hits[0],
      candidates: [],
      nearMisses: [],
    };
  }
  if (hits.length > 1) {
    return {
      status: "ambiguous",
      message: `${hits.length} trips on ${vehicle.name} cover ${date}${time ? "" : " and the notice has no time"}; pick the right one${plateNote}.`,
      vehicleId: vehicle.id,
      match: null,
      candidates: hits,
      nearMisses: [],
    };
  }

  const nearMisses: NearMiss[] = [];
  for (const t of onCar) {
    if (covers(t, date)) {
      if (t.state === "live") {
        nearMisses.push({
          trip: t,
          reason: date === t.start
            ? `Picked up ${t.startTime ?? "later"} on ${date}; ticket was earlier that day`
            : `Returned ${t.endTime ?? "earlier"} on ${date}; ticket was later that day`,
        });
      } else if (t.state === "cancelled") nearMisses.push({ trip: t, reason: `Cancelled ${t.kind === "turo" ? "Turo trip" : "booking"} covering ${date}` });
      else if (t.state === "unconfirmed") nearMisses.push({ trip: t, reason: `Booking still ${t.status.replace(/_/g, " ")} covering ${date}` });
      else nearMisses.push({ trip: t, reason: `Calendar block covering ${date}` });
      continue;
    }
    if (t.state !== "live") continue;
    const after = dayDiff(date, t.end);
    const before = dayDiff(t.start, date);
    if (after > 0 && after <= 3) nearMisses.push({ trip: t, reason: `Returned ${after} day${after > 1 ? "s" : ""} before the ticket` });
    else if (before > 0 && before <= 3) nearMisses.push({ trip: t, reason: `Picked up ${before} day${before > 1 ? "s" : ""} after the ticket` });
  }
  const rank = (n: NearMiss) => (covers(n.trip, date) ? 0 : Math.min(Math.abs(dayDiff(date, n.trip.end)), Math.abs(dayDiff(n.trip.start, date))));
  nearMisses.sort((a, b) => rank(a) - rank(b));

  return {
    status: "no_trip",
    message: `No trip on ${vehicle.name} covers ${date}${time ? ` at ${time}` : ""}${plateNote}.`,
    vehicleId: vehicle.id,
    match: null,
    candidates: [],
    nearMisses: nearMisses.slice(0, 5),
  };
}
