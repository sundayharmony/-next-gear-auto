/**
 * Life Board connector tools. Read-only except `report_maintenance`.
 * Answers never include customer phone numbers, emails, addresses, IDs, VINs or plates.
 */
import { readOutOfService } from "@/lib/vehicles/service-status";
import { getServiceSupabase } from "@/lib/db/supabase";
import { getVehicleDisplayName } from "@/lib/types";
import { getBusinessTodayYyyyMmDd } from "@/lib/utils/booking-dates";
import { addDaysToYmd } from "@/lib/utils/date-helpers";
import { isTuroBlockedSource } from "@/lib/utils/blocked-dates";
import { resolveTuroTripRevenue } from "@/lib/utils/turo-blocked-date";
import { isRevenueStatus } from "@/lib/finance/revenue-status";
import { withContractTotals } from "@/lib/utils/recurring-booking";
import { dedupeActiveTuroRows } from "@/lib/admin/turo-blocked-fetch";
import { prorateBookingRevenueInRange, prorateTripRevenueInRange } from "@/lib/finance/booking-proration";

type Json = Record<string, unknown>;

export interface LifeboardTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  run(args: Json, ctx: { userId: string }): Promise<Json>;
}

/** Bookings that occupy a car (same set the calendar sync uses). */
const ACTIVE_BOOKING_STATUSES = ["pending_approval", "pending", "confirmed", "active", "completed"];
const MAINT_STATUSES = ["pending", "in-progress", "completed", "cancelled"];

const firstName = (name: unknown) => String(name || "").trim().split(/\s+/)[0] || "Guest";
const round2 = (n: number) => Math.round(n * 100) / 100;
const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

interface VehicleRow {
  id: string;
  year?: number | string;
  make?: string;
  model?: string;
  mileage?: number | null;
  maintenance_status?: string | null;
  is_available?: boolean | null;
  is_published?: boolean | null;
  specs?: unknown;
}

async function loadVehicles(): Promise<Map<string, VehicleRow>> {
  const { data, error } = await getServiceSupabase()
    .from("vehicles")
    .select("id, year, make, model, mileage, maintenance_status, is_available, is_published, specs");
  if (error) throw new Error("Couldn't load vehicles");
  return new Map((data || []).map((v) => [String(v.id), v as VehicleRow]));
}

const carName = (vehicles: Map<string, VehicleRow>, id: unknown) =>
  getVehicleDisplayName(vehicles.get(String(id)) || null);

async function loadTrips(from: string, to: string) {
  const sb = getServiceSupabase();
  const [b, t] = await Promise.all([
    sb.from("bookings").select("*").in("status", ACTIVE_BOOKING_STATUSES).lte("pickup_date", to).gte("return_date", from),
    sb
      .from("blocked_dates")
      .select("id, vehicle_id, start_date, end_date, pickup_time, return_time, location, reason, source, earnings, cancelled_at, created_at")
      .lte("start_date", to)
      .gte("end_date", from),
  ]);
  if (b.error || t.error) throw new Error("Couldn't load trips");
  const turoRows = (t.data || []).filter((r) => isTuroBlockedSource(r.source));
  // Drops cancelled trips and a trip that was imported twice.
  const turo = dedupeActiveTuroRows(turoRows) as typeof turoRows;
  return { bookings: b.data || [], turo };
}

const upcomingTrips: LifeboardTool = {
  name: "upcoming_trips",
  title: "Upcoming pickups and returns",
  description:
    "NextGear and Turo trips that start, end or are under way in the next N days (default 14): car, renter first name, pickup and return date/time, pickup location name, source and trip total.",
  inputSchema: {
    type: "object",
    properties: { days: { type: "integer", minimum: 1, maximum: 60, description: "Days ahead to include (default 14)" } },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
  async run(args) {
    const days = Math.min(60, Math.max(1, Number(args.days) || 14));
    const today = getBusinessTodayYyyyMmDd();
    const to = addDaysToYmd(today, days);
    const [vehicles, { bookings, turo }] = await Promise.all([loadVehicles(), loadTrips(today, to)]);
    const trips = [
      ...bookings.map((b) => ({
        source: "nextgear",
        car: carName(vehicles, b.vehicle_id),
        renter: firstName(b.customer_name),
        pickup_date: b.pickup_date,
        pickup_time: b.pickup_time || null,
        return_date: b.return_date,
        return_time: b.return_time || null,
        pickup_location: b.pickup_location_name || null,
        status: b.status,
        total: b.total_price != null ? round2(Number(b.total_price)) : null,
      })),
      ...turo.map((r) => ({
        source: "turo",
        car: carName(vehicles, r.vehicle_id),
        renter: "Turo guest",
        pickup_date: r.start_date,
        pickup_time: r.pickup_time || null,
        return_date: r.end_date,
        return_time: r.return_time || null,
        pickup_location: r.location || null,
        status: "booked",
        total: round2(resolveTuroTripRevenue(r)) || null,
      })),
    ].sort((a, b) => `${a.pickup_date} ${a.pickup_time || ""}`.localeCompare(`${b.pickup_date} ${b.pickup_time || ""}`));
    return { from: today, to, count: trips.length, trips };
  },
};

const earnings: LifeboardTool = {
  name: "earnings",
  title: "Earnings by car",
  description:
    "Revenue for this week (Mon to today), this month, or a custom date range, per car and in total, split NextGear vs Turo. Trip revenue is prorated to the days inside the range, like the admin Finances page.",
  inputSchema: {
    type: "object",
    properties: {
      period: { type: "string", enum: ["week", "month", "custom"], description: "Default week" },
      from: { type: "string", description: "YYYY-MM-DD, for custom" },
      to: { type: "string", description: "YYYY-MM-DD, for custom" },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
  async run(args) {
    const today = getBusinessTodayYyyyMmDd();
    let from: string;
    let to = today;
    if (args.period === "custom") {
      if (!isYmd(args.from) || !isYmd(args.to) || args.from > args.to) throw new Error("custom needs from and to as YYYY-MM-DD");
      from = args.from;
      to = args.to;
    } else if (args.period === "month") {
      from = today.slice(0, 8) + "01";
    } else {
      const dow = new Date(`${today}T12:00:00`).getDay();
      from = addDaysToYmd(today, -((dow + 6) % 7));
    }
    const [vehicles, { bookings, turo }] = await Promise.all([loadVehicles(), loadTrips(from, to)]);
    const per = new Map<string, { car: string; nextgear: number; turo: number; trips: number }>();
    const add = (vid: unknown, key: "nextgear" | "turo", amt: number) => {
      if (!(amt > 0)) return;
      const k = String(vid);
      const row = per.get(k) || { car: carName(vehicles, vid), nextgear: 0, turo: 0, trips: 0 };
      row[key] += amt;
      row.trips += 1;
      per.set(k, row);
    };
    for (const raw of bookings) {
      if (!isRevenueStatus(raw.status)) continue;
      const b = withContractTotals(raw);
      add(b.vehicle_id, "nextgear", prorateBookingRevenueInRange(Number(b.total_price) || 0, b.pickup_date, b.return_date, from, to));
    }
    for (const r of turo) {
      add(r.vehicle_id, "turo", prorateTripRevenueInRange(r.start_date, r.end_date, resolveTuroTripRevenue(r), from, to));
    }
    const cars = [...per.values()]
      .map((r) => ({ car: r.car, nextgear: round2(r.nextgear), turo: round2(r.turo), total: round2(r.nextgear + r.turo), trips: r.trips }))
      .sort((a, b) => b.total - a.total);
    const sum = (k: "nextgear" | "turo" | "total") => round2(cars.reduce((s, c) => s + c[k], 0));
    return { from, to, total: sum("total"), nextgear: sum("nextgear"), turo: sum("turo"), cars, note: "Revenue before expenses." };
  },
};

const fleetStatus: LifeboardTool = {
  name: "fleet_status",
  title: "Fleet status",
  description:
    "Every car in service with its id, mileage, maintenance status, whether it is on a trip today, and its next pickup. Use the id with report_maintenance.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
  async run() {
    const today = getBusinessTodayYyyyMmDd();
    const [vehicles, { bookings, turo }] = await Promise.all([loadVehicles(), loadTrips(today, addDaysToYmd(today, 60))]);
    const occ = [
      ...bookings.filter((b) => b.status !== "completed").map((b) => ({ vid: String(b.vehicle_id), s: b.pickup_date as string, e: b.return_date as string, src: "nextgear" })),
      ...turo.map((r) => ({ vid: String(r.vehicle_id), s: r.start_date as string, e: r.end_date as string, src: "turo" })),
    ];
    const cars = [...vehicles.values()].filter((v) => !readOutOfService(v.specs)).map((v) => {
      const mine = occ.filter((o) => o.vid === String(v.id)).sort((a, b) => a.s.localeCompare(b.s));
      const now = mine.find((o) => o.s <= today && o.e >= today);
      const next = mine.find((o) => o.s > today);
      return {
        id: v.id,
        car: getVehicleDisplayName(v),
        mileage: v.mileage ?? null,
        maintenance_status: v.maintenance_status || "good",
        listed: v.is_published !== false,
        on_trip_today: now ? { source: now.src, until: now.e } : null,
        next_pickup: next ? { source: next.src, date: next.s } : null,
      };
    });
    return { date: today, cars: cars.sort((a, b) => a.car.localeCompare(b.car)) };
  },
};

const maintenanceDue: LifeboardTool = {
  name: "maintenance_due",
  title: "Open maintenance",
  description: "Open maintenance items (pending or in progress) with car, title, scheduled date and cost, soonest first.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
  async run() {
    const [vehicles, res] = await Promise.all([
      loadVehicles(),
      getServiceSupabase()
        .from("maintenance_records")
        .select("id, vehicle_id, title, description, status, cost, scheduled_date, created_at")
        .in("status", ["pending", "in-progress"])
        .order("scheduled_date", { ascending: true, nullsFirst: false }),
    ]);
    if (res.error) throw new Error("Couldn't load maintenance");
    const today = getBusinessTodayYyyyMmDd();
    const items = (res.data || []).map((m) => ({
      id: m.id,
      car: carName(vehicles, m.vehicle_id),
      title: m.title || "",
      description: m.description || "",
      status: m.status,
      cost: m.cost ?? null,
      scheduled_date: m.scheduled_date || null,
      overdue: Boolean(m.scheduled_date && String(m.scheduled_date).slice(0, 10) < today),
    }));
    return { count: items.length, items };
  },
};

const reportMaintenance: LifeboardTool = {
  name: "report_maintenance",
  title: "File a maintenance report",
  description:
    "Create a maintenance record on the website's Maintenance page, and update the car's maintenance status like the admin panel does. Identify the car by vehicle_id (from fleet_status) or by a name such as 'Sentra' or '2016 Audi A6'.",
  inputSchema: {
    type: "object",
    properties: {
      vehicle_id: { type: "string" },
      vehicle: { type: "string", description: "Car name if no vehicle_id, e.g. 'Sentra'" },
      title: { type: "string", minLength: 1, maxLength: 200 },
      description: { type: "string", maxLength: 4000 },
      cost: { type: "number", minimum: 0 },
      status: { type: "string", enum: MAINT_STATUSES, description: "Default pending" },
      scheduled_date: { type: "string", description: "YYYY-MM-DD" },
      completed_date: { type: "string", description: "YYYY-MM-DD" },
      notes: { type: "string", maxLength: 4000 },
    },
    required: ["title"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(args, ctx) {
    const title = String(args.title || "").trim().slice(0, 200);
    if (!title) throw new Error("title is required");
    const vehicles = await loadVehicles();
    let vehicleId = args.vehicle_id ? String(args.vehicle_id) : "";
    if (vehicleId && !vehicles.has(vehicleId)) throw new Error("Unknown vehicle_id");
    if (!vehicleId) {
      const q = String(args.vehicle || "").trim().toLowerCase();
      if (!q) throw new Error("Give vehicle_id or vehicle");
      const words = q.split(/\s+/);
      const hits = [...vehicles.values()].filter((v) => {
        const n = getVehicleDisplayName(v).toLowerCase();
        return words.every((w) => n.includes(w));
      });
      if (hits.length !== 1) {
        throw new Error(
          hits.length ? `"${args.vehicle}" matches ${hits.length} cars: ${hits.map((h) => getVehicleDisplayName(h)).join(", ")}` : `No car matches "${args.vehicle}"`
        );
      }
      vehicleId = String(hits[0].id);
    }
    const cost = args.cost == null ? null : Number(args.cost);
    if (cost != null && (!Number.isFinite(cost) || cost < 0)) throw new Error("cost must be 0 or more");
    for (const k of ["scheduled_date", "completed_date"] as const) {
      if (args[k] != null && !isYmd(args[k])) throw new Error(`${k} must be YYYY-MM-DD`);
    }
    const status = MAINT_STATUSES.includes(String(args.status)) ? String(args.status) : "pending";
    const id = "mt_" + crypto.randomUUID();
    const sb = getServiceSupabase();
    const { error } = await sb.from("maintenance_records").insert({
      id,
      vehicle_id: vehicleId,
      title,
      description: String(args.description || "").slice(0, 4000),
      status,
      cost,
      photo_urls: [],
      scheduled_date: (args.scheduled_date as string) || null,
      started_date: null,
      completed_date: (args.completed_date as string) || (status === "completed" ? getBusinessTodayYyyyMmDd() : null),
      notes: [String(args.notes || "").slice(0, 4000), `Filed from Life Board (${ctx.userId})`].filter(Boolean).join("\n"),
    });
    if (error) throw new Error("Couldn't save the maintenance record");
    const vehicleMaintenanceStatus = status === "completed" ? "good" : status === "in-progress" ? "in-maintenance" : "needs-service";
    if (status !== "cancelled") await sb.from("vehicles").update({ maintenance_status: vehicleMaintenanceStatus }).eq("id", vehicleId);
    return { created: true, id, car: carName(vehicles, vehicleId), title, status };
  },
};

export const LIFEBOARD_TOOLS: LifeboardTool[] = [upcomingTrips, earnings, fleetStatus, maintenanceDue, reportMaintenance];
