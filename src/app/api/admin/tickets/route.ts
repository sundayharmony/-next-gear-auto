import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { getVehicleDisplayName } from "@/lib/types";
import { validateDocumentLineItems } from "@/lib/documents/document-line-items";
import { parseTripAssociation } from "@/lib/documents/trip-association";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

// GET: List tickets with optional filters
export async function GET(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();

  try {
    const { searchParams } = new URL(req.url);
    const bookingId = searchParams.get("booking_id");
    const customerId = searchParams.get("customer_id");
    const vehicleId = searchParams.get("vehicle_id");
    const status = searchParams.get("status");

    const baseColumns = `
        id,
        booking_id,
        blocked_date_id,
        line_items,
        customer_id,
        vehicle_id,
        license_plate,
        ticket_type,
        violation_date,
        state,
        municipality,
        court_id,
        prefix,
        ticket_number,
        amount_due,
        status,
        notes,
        created_at,
        vehicles(id, year, make, model),
        bookings(id, customer_name, pickup_date, return_date)
      `;
    const buildQuery = (columns: string) => {
      let query = supabase
        .from("tickets")
        .select(columns)
        .order("violation_date", { ascending: false });
      if (bookingId) query = query.eq("booking_id", bookingId);
      if (customerId) query = query.eq("customer_id", customerId);
      if (vehicleId) query = query.eq("vehicle_id", vehicleId);
      if (status && status !== "all") query = query.eq("status", status);
      // Add limit to prevent fetching unlimited rows
      return query.limit(1000);
    };

    // packet_printed_at comes from supabase-ticket-packet-printed.sql; fall back if it isn't applied yet.
    let { data, error } = await buildQuery(`packet_printed_at,${baseColumns}`);
    if (error && /packet_printed_at/i.test(error.message)) {
      ({ data, error } = await buildQuery(baseColumns));
    }

    if (error) {
      logger.error("Tickets GET error:", error);
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 500 }
      );
    }

    const rows = (data || []) as unknown as Array<Record<string, unknown> & { packet_printed_at?: string | null }>;
    const records = rows.map((t) => {
      const v = t.vehicles as unknown as {
        year: number;
        make: string;
        model: string;
      } | null;
      const b = t.bookings as unknown as {
        id: string;
        customer_name: string;
        pickup_date: string;
        return_date: string;
      } | null;
      return {
        id: t.id,
        bookingId: t.booking_id,
        blockedDateId: t.blocked_date_id ?? null,
        lineItems: (t.line_items as unknown) ?? [],
        customerId: t.customer_id,
        vehicleId: t.vehicle_id,
        licensePlate: t.license_plate || "",
        ticketType: t.ticket_type || "traffic",
        violationDate: t.violation_date || "",
        state: t.state || "",
        municipality: t.municipality || "",
        courtId: t.court_id || "",
        prefix: t.prefix || "",
        ticketNumber: t.ticket_number || "",
        amountDue: t.amount_due || 0,
        status: t.status || "unpaid",
        notes: t.notes || "",
        createdAt: t.created_at || "",
        packetPrintedAt: t.packet_printed_at ?? null,
        vehicleName: v ? getVehicleDisplayName(v) : "",
        customerName: b?.customer_name || "",
        bookingDates: b
          ? `${b.pickup_date} → ${b.return_date}`
          : "",
      };
    });

    return NextResponse.json({ success: true, data: records }, {
      headers: {
        "Cache-Control": "no-store, no-cache",
      },
    });
  } catch (error) {
    logger.error("Tickets GET error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch tickets" },
      { status: 500 }
    );
  }
}

/** Vehicle + plate for a ticket: the explicit vehicle, else the linked trip's vehicle. */
async function resolveVehiclePlate(
  supabase: ReturnType<typeof getServiceSupabase>,
  vehicleId: string | null | undefined,
  trip: { bookingId: string | null; blockedDateId: string | null },
): Promise<{ vehicleId: string | null; plate: string | null }> {
  let vid = vehicleId || null;
  if (!vid && trip.bookingId) {
    const { data } = await supabase.from("bookings").select("vehicle_id").eq("id", trip.bookingId).maybeSingle();
    vid = (data?.vehicle_id as string | null) ?? null;
  }
  if (!vid && trip.blockedDateId) {
    const { data } = await supabase.from("blocked_dates").select("vehicle_id").eq("id", trip.blockedDateId).maybeSingle();
    vid = (data?.vehicle_id as string | null) ?? null;
  }
  if (!vid) return { vehicleId: null, plate: null };
  const { data: v } = await supabase.from("vehicles").select("license_plate").eq("id", vid).maybeSingle();
  return { vehicleId: vid, plate: (v?.license_plate as string | null) || null };
}

// POST: Create a new ticket
export async function POST(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();

  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const trip = parseTripAssociation(body);
    const {
      customerId,
      vehicleId,
      licensePlate,
      ticketType,
      violationDate,
      state,
      municipality,
      courtId,
      prefix,
      ticketNumber,
      amountDue,
      status,
      notes,
    } = body;

    if (!violationDate) {
      return NextResponse.json(
        { success: false, message: "Violation date is required" },
        { status: 400 }
      );
    }

    // Validate booking_id exists if provided
    if (trip.bookingId) {
      const { data: booking, error: bookingErr } = await supabase
        .from("bookings")
        .select("id")
        .eq("id", trip.bookingId)
        .maybeSingle();

      if (bookingErr || !booking) {
        return NextResponse.json(
          { success: false, message: "Booking not found" },
          { status: 404 }
        );
      }
    }

    const lineParsed = validateDocumentLineItems(body.lineItems);
    if (!lineParsed.ok) {
      return NextResponse.json({ success: false, message: lineParsed.message }, { status: 400 });
    }

    const id = "tkt_" + crypto.randomUUID();
    // Fill the vehicle and plate from the trip when staff left them blank.
    const resolved = !vehicleId || !licensePlate ? await resolveVehiclePlate(supabase, vehicleId, trip) : null;

    const insertRow: Record<string, unknown> = {
        id,
        booking_id: trip.bookingId,
        blocked_date_id: trip.blockedDateId,
        customer_id: customerId || null,
        vehicle_id: vehicleId || resolved?.vehicleId || null,
        license_plate: licensePlate || resolved?.plate || null,
        ticket_type: ticketType || "parking",
        violation_date: violationDate,
        state: state || null,
        municipality: municipality || null,
        court_id: courtId || null,
        prefix: prefix || null,
        ticket_number: ticketNumber || null,
        amount_due: amountDue ? parseFloat(amountDue) : 0,
        status: status || "unpaid",
        notes: notes || null,
        line_items: lineParsed.items,
    };
    let { data, error } = await supabase.from("tickets").insert(insertRow).select().maybeSingle();
    if (error && /column/i.test(error.message)) {
      delete insertRow.blocked_date_id;
      delete insertRow.line_items;
      const retry = await supabase.from("tickets").insert(insertRow).select().maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      logger.error("Ticket create error:", error);
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}

// PUT: Update a ticket
export async function PUT(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();

  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const { id, ...updates } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, message: "Ticket ID required" },
        { status: 400 }
      );
    }

    // Validate UUID format (tickets use tkt_ prefix, so check the part after prefix)
    if (!id.startsWith("tkt_")) {
      return NextResponse.json(
        { success: false, message: "Invalid ticket ID format" },
        { status: 400 }
      );
    }

    const dbUpdates: Record<string, unknown> = {};
    if (updates.bookingId !== undefined || updates.blockedDateId !== undefined) {
      const trip = parseTripAssociation(updates);
      dbUpdates.booking_id = trip.bookingId;
      dbUpdates.blocked_date_id = trip.blockedDateId;
    }
    if (updates.lineItems !== undefined) {
      const lineParsed = validateDocumentLineItems(updates.lineItems);
      if (!lineParsed.ok) {
        return NextResponse.json({ success: false, message: lineParsed.message }, { status: 400 });
      }
      dbUpdates.line_items = lineParsed.items;
    }
    if (updates.customerId !== undefined) dbUpdates.customer_id = updates.customerId;
    if (updates.vehicleId !== undefined) dbUpdates.vehicle_id = updates.vehicleId;
    if (updates.licensePlate !== undefined) dbUpdates.license_plate = updates.licensePlate;
    if (updates.ticketType !== undefined) dbUpdates.ticket_type = updates.ticketType;
    if (updates.violationDate !== undefined) dbUpdates.violation_date = updates.violationDate;
    if (updates.state !== undefined) dbUpdates.state = updates.state;
    if (updates.municipality !== undefined) dbUpdates.municipality = updates.municipality;
    if (updates.courtId !== undefined) dbUpdates.court_id = updates.courtId;
    if (updates.prefix !== undefined) dbUpdates.prefix = updates.prefix;
    if (updates.ticketNumber !== undefined) dbUpdates.ticket_number = updates.ticketNumber;
    if (updates.amountDue !== undefined) {
      const parsedAmount = parseFloat(updates.amountDue);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
        return NextResponse.json(
          { success: false, error: "amountDue must be a valid non-negative number" },
          { status: 400 }
        );
      }
      dbUpdates.amount_due = parsedAmount;
    }
    if (updates.status !== undefined) dbUpdates.status = updates.status;
    if (updates.notes !== undefined) dbUpdates.notes = updates.notes;
    if (updates.licensePlate !== undefined && !String(updates.licensePlate || "").trim()) {
      const trip = parseTripAssociation(updates);
      const resolved = await resolveVehiclePlate(supabase, updates.vehicleId, trip);
      if (resolved.plate) dbUpdates.license_plate = resolved.plate;
      if (!updates.vehicleId && resolved.vehicleId) dbUpdates.vehicle_id = resolved.vehicleId;
    }

    const { error } = await supabase
      .from("tickets")
      .update(dbUpdates)
      .eq("id", id);

    if (error) {
      logger.error("Ticket update error:", error);
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: "Ticket updated" });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}

// DELETE: Delete a ticket
export async function DELETE(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, message: "Ticket ID required" },
        { status: 400 }
      );
    }

    // Validate ID format (tickets use tkt_ prefix)
    if (!id.startsWith("tkt_")) {
      return NextResponse.json(
        { success: false, message: "Invalid ticket ID format" },
        { status: 400 }
      );
    }

    const { error } = await supabase.from("tickets").delete().eq("id", id);

    if (error) {
      logger.error("Ticket delete error:", error);
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: "Ticket deleted" });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}
