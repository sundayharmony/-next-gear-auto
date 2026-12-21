import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { getVehicleDisplayName } from "@/lib/types";
import { getBookingOccupancyEndDate } from "@/lib/utils/recurring-booking";
import { TURO_BLOCKED_SOURCE, isBlockedDateCancelled } from "@/lib/utils/blocked-dates";
import { getTuroDriverFromReason } from "@/lib/utils/turo-blocked-date";
import { isSameTicket } from "@/lib/tickets/notice-import";
import {
  matchTicketToTrip,
  parseTimeTo24h,
  type FleetVehicle,
  type TripCandidate,
} from "@/lib/tickets/trip-match";
import { logger } from "@/lib/utils/logger";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

interface MatchInput {
  key: string;
  courtId?: string;
  prefix?: string;
  ticketNumber: string;
  violationDate: string;
  violationTime?: string;
  plate?: string;
}

const LIVE = new Set(["confirmed", "active", "completed"]);
const UNCONFIRMED = new Set(["pending", "pending_approval"]);

function shiftDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * POST { tickets: MatchInput[] } -> for each ticket: the stored ticket with the same number
 * (if any) and the trip match with near misses.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const input = (Array.isArray(body?.tickets) ? body.tickets : []) as MatchInput[];
    if (input.length === 0 || input.length > 200) {
      return NextResponse.json({ success: false, message: "Send 1 to 200 tickets" }, { status: 400 });
    }
    const supabase = getServiceSupabase();
    const dates = input.map((t) => (t.violationDate || "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const from = shiftDays(dates[0] ?? "2000-01-01", -4);
    const to = shiftDays(dates[dates.length - 1] ?? "2000-01-01", 4);

    const [vehiclesRes, bookingsRes, ticketsRes] = await Promise.all([
      supabase.from("vehicles").select("id, year, make, model, license_plate"),
      supabase
        .from("bookings")
        .select("id, vehicle_id, customer_id, customer_name, pickup_date, return_date, pickup_time, return_time, status, admin_notes")
        .lte("pickup_date", to)
        .limit(5000),
      supabase
        .from("tickets")
        .select("id, booking_id, blocked_date_id, vehicle_id, customer_id, license_plate, ticket_type, violation_date, state, municipality, court_id, prefix, ticket_number, amount_due, status, notes")
        .limit(2000),
    ]);
    if (vehiclesRes.error || bookingsRes.error || ticketsRes.error) {
      throw vehiclesRes.error || bookingsRes.error || ticketsRes.error;
    }
    let blocksRes: { data: unknown[] | null; error: { message: string } | null } = await supabase
      .from("blocked_dates")
      .select("id, vehicle_id, start_date, end_date, pickup_time, return_time, source, reason, cancelled_at")
      .lte("start_date", to)
      .gte("end_date", from);
    if (blocksRes.error && /column/i.test(blocksRes.error.message)) {
      blocksRes = await supabase
        .from("blocked_dates")
        .select("id, vehicle_id, start_date, end_date, source, reason")
        .lte("start_date", to)
        .gte("end_date", from);
    }
    if (blocksRes.error) throw blocksRes.error;

    const vehicleNames = new Map<string, string>();
    const vehicles: FleetVehicle[] = (vehiclesRes.data || []).map((v) => {
      const name = getVehicleDisplayName(v);
      vehicleNames.set(v.id, name);
      return { id: v.id, name, plate: String(v.license_plate || "") };
    });

    const trips: TripCandidate[] = [];
    for (const b of bookingsRes.data || []) {
      const end = getBookingOccupancyEndDate(b);
      if (end < from) continue;
      const status = String(b.status || "");
      trips.push({
        kind: "booking",
        id: b.id,
        vehicleId: b.vehicle_id ?? null,
        vehicleName: vehicleNames.get(b.vehicle_id) ?? "",
        label: b.customer_name || "Website booking",
        customerId: b.customer_id ?? null,
        start: String(b.pickup_date || "").slice(0, 10),
        end,
        startTime: parseTimeTo24h(b.pickup_time),
        endTime: parseTimeTo24h(b.return_time),
        state: LIVE.has(status) ? "live" : UNCONFIRMED.has(status) ? "unconfirmed" : "cancelled",
        status,
      });
    }
    for (const r of (blocksRes.data || []) as Record<string, string | null>[]) {
      const turo = r.source === TURO_BLOCKED_SOURCE;
      const cancelled = isBlockedDateCancelled({ cancelled_at: r.cancelled_at, reason: r.reason });
      const vehicleId = r.vehicle_id ?? null;
      trips.push({
        kind: turo ? "turo" : "block",
        id: String(r.id),
        vehicleId,
        vehicleName: vehicleId ? vehicleNames.get(vehicleId) ?? "" : "",
        label: turo ? `Turo — ${getTuroDriverFromReason(r.reason) || "guest"}` : `Block — ${r.reason || "no reason"}`,
        customerId: null,
        start: String(r.start_date).slice(0, 10),
        end: String(r.end_date).slice(0, 10),
        startTime: parseTimeTo24h(r.pickup_time),
        endTime: parseTimeTo24h(r.return_time),
        state: turo ? (cancelled ? "cancelled" : "live") : cancelled ? "cancelled" : "block",
        status: cancelled ? "cancelled" : turo ? "turo" : "blocked",
      });
    }

    const stored = ticketsRes.data || [];
    const existingIds: string[] = [];
    const results = input.map((t) => {
      const existing = stored.find((s) =>
        isSameTicket({ courtId: s.court_id, prefix: s.prefix, ticketNumber: s.ticket_number }, t),
      ) ?? null;
      if (existing) existingIds.push(existing.id);
      return {
        key: t.key,
        existing,
        match: matchTicketToTrip(
          { plate: t.plate || existing?.license_plate || "", violationDate: t.violationDate, violationTime: t.violationTime },
          vehicles,
          trips,
        ),
      };
    });

    const noticeFiles: Record<string, string[]> = {};
    if (existingIds.length) {
      const { data: docs } = await supabase
        .from("ticket_evidence_documents")
        .select("ticket_id, file_name")
        .eq("kind", "citation")
        .in("ticket_id", existingIds);
      for (const d of docs || []) (noticeFiles[d.ticket_id] ??= []).push(d.file_name);
    }

    return NextResponse.json(
      { success: true, results: results.map((r) => ({ ...r, noticeFiles: r.existing ? noticeFiles[r.existing.id] ?? [] : [] })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    logger.error("Ticket import match error:", err);
    return NextResponse.json({ success: false, message: "Could not match trips" }, { status: 500 });
  }
}
