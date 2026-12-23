import { blocksNewTrip, NOT_IN_SERVICE_MESSAGE } from "@/lib/vehicles/service-status-db";
import { withCustomerIdPhotos } from "@/lib/customers/id-on-file";
import { escapeLike } from "@/lib/db/escape-like";
import { bookingLookupLimiter, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { tripPhotoGateError } from "@/lib/trip-photos/status";
import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import {
  sendBookingConfirmationWithAgreement,
  sendBookingPendingEmail,
  sendBookingSignAgreement,
  sendAdminNewBooking,
  sendCancellationEmail,
} from "@/lib/email/mailer";
import { logger } from "@/lib/utils/logger";
import { getAuthFromRequest, type TokenPayload } from "@/lib/auth/jwt";
import { getVehicleDisplayName } from "@/lib/types";
import { checkBookingOverlap } from "@/lib/utils/booking-overlap";
import { getBusinessTodayYyyyMmDd, isYyyyMmDd, isoDateOrderingOk } from "@/lib/utils/booking-dates";
import { isManagerFeatureEnabled } from "@/lib/config/feature-flags";
import { regenerateSignedAgreementForBooking } from "@/lib/agreement/signed-agreement";
import {
  bookingIntersectsRange,
  enrichBookingOverdueFields,
  getStagedRecurringReturnDate,
  getNextRecurringPeriodEnd,
  parseRecurringBookingMeta,
  upsertRecurringBookingMeta,
} from "@/lib/utils/recurring-booking";
import {
  fetchGlobalOccupancy,
  occupancyToBookingRowCompat,
  sortOccupancyEntries,
} from "@/lib/admin/vehicle-occupancy";
import { validateBookingStatusPatch } from "@/lib/bookings";
import { queueGoogleCalendarBookingSync } from "@/lib/integrations/google-calendar/hooks";
import {
  canManageBooking,
  canViewBookingFinancials,
  redactBookingFinancials,
} from "@/lib/bookings/financial-access";
import { bookingCustomerOrFilter, bookingSearchOrFilter, sanitizePostgrestSearch } from "@/lib/utils/safe-url";
import { isValidEmailFormat } from "@/lib/utils/validation";
import { notifyVehicleOwner } from "@/lib/owner/notifications";
import {
  PUBLIC_BOOKING_ADVANCE_ERROR,
  publicPickupMeetsMinimumAdvance,
} from "@/lib/booking/public-booking-guards";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const bookingId = searchParams.get("id");
  const customerId = searchParams.get("customer_id");
  const customerEmail = searchParams.get("customer_email");
  const status = searchParams.get("status");
  const limitParam = searchParams.get("limit");
  const fromDate = searchParams.get("from");
  const toDate = searchParams.get("to");
  const search = searchParams.get("search");
  const sortParam = searchParams.get("sort");
  const orderParam = searchParams.get("order");
  const pageParam = searchParams.get("page");
  const perPageParam = searchParams.get("per_page");
  const supabase = getServiceSupabase();

  // ── Authentication ────────────────────────────────────────────────
  // Determine caller identity. Admins can see all bookings; customers
  // can only see their own. Unauthenticated callers get limited data
  // for single-booking lookup only (needed by success/agreement pages).
  let auth: TokenPayload | null = null;
  try { auth = await getAuthFromRequest(request); } catch { /* unauthenticated */ }

  const isAdmin = auth?.role === "admin";
  const isManager = auth?.role === "manager";
  const callerEmail = auth?.email?.toLowerCase().trim();

  // Column mapping for sort parameter
  const sortColumnMap: Record<string, string> = {
    customer_name: "customer_name",
    pickup_date: "pickup_date",
    return_date: "return_date",
    total_price: "total_price",
    deposit: "deposit",
    status: "status",
    created_at: "created_at",
  };

  // Determine sort column (default: created_at) and order (default: desc)
  const sortColumn = sortParam && sortColumnMap[sortParam] ? sortColumnMap[sortParam] : "created_at";
  const isAscending = orderParam === "asc";

  // Pagination
  const page = pageParam ? Math.max(1, parseInt(pageParam, 10) || 1) : null;
  const perPage = perPageParam ? Math.min(Math.max(1, parseInt(perPageParam, 10) || 50), 200) : 50;
  const offset = page !== null && page > 0 ? (page - 1) * perPage : null;

  try {
    // Single booking lookup (used by success page) — single query with JOIN
    if (bookingId) {
      if (!auth) {
        const lookupCheck = await bookingLookupLimiter.check(getClientIp(request));
        if (!lookupCheck.allowed) return rateLimitResponse(lookupCheck.resetAt);
      }
      const { data: booking, error } = await supabase
        .from("bookings")
        .select("*, vehicles(year, make, model)")
        .eq("id", bookingId)
        .maybeSingle();

      if (error || !booking) {
        return NextResponse.json(
          { success: false, message: "Booking not found" },
          { status: 404 }
        );
      }

      const v = booking.vehicles as unknown as { year: number; make: string; model: string } | null;
      const { vehicles: _v, ...rest } = booking;

      const isOwner = isAdmin ||
        (isManager && booking.created_by_user_id === auth?.sub && booking.origin_channel === "manager_panel") ||
        (callerEmail && booking.customer_email?.toLowerCase().trim() === callerEmail);

      // Strip sensitive fields for non-owners (unauthenticated success/agreement page callers)
      // customer_email is included so the agreement signing page can send it back
      // for server-side ownership verification
      const safeData = isOwner ? rest : {
        id: rest.id,
        vehicle_id: rest.vehicle_id,
        pickup_date: rest.pickup_date,
        return_date: rest.return_date,
        pickup_time: rest.pickup_time,
        return_time: rest.return_time,
        total_price: rest.total_price,
        deposit: rest.deposit,
        status: rest.status,
        customer_name: rest.customer_name,
        customer_email: rest.customer_email,
        extras: rest.extras,
        agreement_signed_at: rest.agreement_signed_at,
        signed_name: rest.signed_name,
        rental_agreement_url: rest.rental_agreement_url,
      };

      let outData: Record<string, unknown> = {
        ...safeData,
        vehicle_name: v ? getVehicleDisplayName(v) : "Vehicle",
      };
      // Managers never see financial data unless an admin granted per-booking
      // access. Applied to BOTH the owner (full) and non-owner (subset) shapes
      // so a manager cannot read totals by guessing a booking id.
      if (isManager) {
        outData = redactBookingFinancials(outData, canViewBookingFinancials("manager", booking));
      }

      return NextResponse.json({
        success: true,
        data: outData,
      }, {
        headers: {
          "Cache-Control": "no-store",
        },
      });
    }

    // ── List bookings — require authentication ──────────────────────
    // Admin: full access. Customer: own bookings only. No auth: rejected.
    if (!auth) {
      return NextResponse.json(
        { success: false, message: "Authentication required" },
        { status: 401 }
      );
    }

    const includeTuro = searchParams.get("includeTuro") === "true";
    if (includeTuro && (isAdmin || isManager) && auth.sub) {
      let bq = supabase.from("bookings").select("*, vehicles(year, make, model)");
      if (isAdmin) {
        if (customerId && customerEmail) {
          bq = bq.or(bookingCustomerOrFilter(customerId, customerEmail));
        } else if (customerId) {
          bq = bq.eq("customer_id", customerId);
        } else if (customerEmail) {
          bq = bq.ilike("customer_email", escapeLike(customerEmail));
        }
      } else if (isManager) {
        bq = bq.eq("origin_channel", "manager_panel").eq("created_by_user_id", auth.sub);
        bq = bq.not("status", "in", "(cancelled,completed)");
      }
      if (toDate) {
        bq = bq.lte("pickup_date", toDate);
      }
      bq = bq.order(sortColumn, { ascending: isAscending }).limit(2000);
      const { data: bookingRowsRaw, error: bqErr } = await bq;
      if (bqErr) {
        logger.error("Bookings includeTuro fetch error:", bqErr);
        return NextResponse.json(
          { success: false, message: "Failed to fetch bookings" },
          { status: 500 }
        );
      }
      const role = isAdmin ? "admin" : "manager";
      let merged = await fetchGlobalOccupancy(supabase, role, auth.sub, {
        bookingRows: (bookingRowsRaw || []) as Record<string, unknown>[],
        status,
        from: fromDate,
        to: toDate,
      });
      if (search) {
        const safeSearch = (search || "").slice(0, 100);
        const sanitized = sanitizePostgrestSearch(safeSearch);
        if (sanitized) {
          const low = sanitized.toLowerCase();
          merged = merged.filter((e) => {
            const idHay = `${e.id} ${e.blocked_date_id || ""}`.toLowerCase();
            const nameHay = e.customer_name.toLowerCase();
            const emailHay = (e.customer_email || "").toLowerCase();
            const reasonHay = (e.reason || "").toLowerCase();
            const vehicleHay = e.vehicleName.toLowerCase();
            return (
              idHay.includes(low) ||
              nameHay.includes(low) ||
              emailHay.includes(low) ||
              reasonHay.includes(low) ||
              vehicleHay.includes(low)
            );
          });
        }
      }
      merged = sortOccupancyEntries(merged, sortColumn, isAscending);
      const today = getBusinessTodayYyyyMmDd();
      const rawList = (bookingRowsRaw || []) as Record<string, unknown>[];
      const enriched = merged.map((e) => {
        const base = occupancyToBookingRowCompat(e) as Record<string, unknown>;
        if (e.kind === "booking") {
          const raw = rawList.find((x) => String(x.id) === e.id);
          if (raw) {
            const v = raw.vehicles as { year?: number; make?: string; model?: string } | null;
            const { vehicles: _v, ...rest } = raw;
            const overdueFields = enrichBookingOverdueFields(
              {
                pickup_date: String(rest.pickup_date ?? e.pickup_date),
                return_date: String(rest.return_date ?? e.return_date),
                status: String(rest.status ?? e.status),
                total_price: rest.total_price as number | null,
                deposit: rest.deposit as number | null,
                admin_notes: (rest.admin_notes as string | null) ?? null,
              },
              today
            );
            const mergedRow = {
              ...rest,
              ...base,
              vehicleName: v ? getVehicleDisplayName(v) : (base.vehicleName as string),
              customerName: (rest.customer_name as string) || "Guest",
              ...overdueFields,
            };
            // Re-spreading `rest` reintroduces raw financial columns; redact
            // them for managers so nothing leaks past the central rule.
            return isManager
              ? redactBookingFinancials(mergedRow, canViewBookingFinancials("manager", raw))
              : mergedRow;
          }
        }
        if (e.kind === "booking") {
          const overdueFields = enrichBookingOverdueFields(
            {
              pickup_date: e.pickup_date,
              return_date: e.return_date,
              status: e.status,
              total_price: null,
              deposit: null,
              admin_notes: null,
            },
            today
          );
          Object.assign(base, overdueFields);
        } else {
          base.is_overdue = false;
        }
        return base;
      });
      if (page !== null && offset !== null) {
        const total = enriched.length;
        const pageSlice = enriched.slice(offset, offset + perPage);
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        return NextResponse.json(
          {
            data: isAdmin || isManager ? await withCustomerIdPhotos(supabase, pageSlice) : pageSlice,
            success: true,
            total,
            page,
            totalPages,
          },
          {
            headers: {
              "Cache-Control": "no-store",
            },
          }
        );
      }
      return NextResponse.json({ data: isAdmin || isManager ? await withCustomerIdPhotos(supabase, enriched) : enriched, success: true }, {
        headers: {
          "Cache-Control": "no-store",
        },
      });
    }

    let query = supabase
      .from("bookings")
      .select("*, vehicles(year, make, model)", { count: "exact" });

    if (isAdmin) {
      // Admins can filter by any customer
      // Use proper Supabase or() method with separate filter conditions
      if (customerId && customerEmail) {
        query = query.or(bookingCustomerOrFilter(customerId, customerEmail));
      } else if (customerId) {
        query = query.eq("customer_id", customerId);
      } else if (customerEmail) {
        query = query.ilike("customer_email", escapeLike(customerEmail));
      }
    } else if (isManager && auth?.sub) {
      query = query.eq("origin_channel", "manager_panel").eq("created_by_user_id", auth.sub);
    } else if (callerEmail) {
      // Customers can only see their own bookings — enforce by caller's JWT email
      // Exact, case-insensitive match. "*" is a PostgREST wildcard that LIKE escaping
      // can't neutralise, so such (legacy) addresses fall back to a plain equality.
      query = callerEmail.includes("*")
        ? query.eq("customer_email", callerEmail)
        : query.ilike("customer_email", escapeLike(callerEmail));
    } else {
      // No email in token — return nothing
      return NextResponse.json({ data: [], total: 0 });
    }
    if (status) {
      query = query.eq("status", status);
    }
    // Date range: widen SQL fetch; intersect using rolled occupancy end after enrich
    const hasDateRange = !!(fromDate || toDate);
    if (toDate) {
      query = query.lte("pickup_date", toDate);
    }
    if (hasDateRange && !limitParam && offset === null) {
      query = query.limit(2000);
    }
    // Server-side search: filter by customer_name, customer_email, or id (case-insensitive)
    if (search) {
      // Limit search length to 100 characters
      const safeSearch = (search || "").slice(0, 100);
      // Sanitize search to prevent PostgREST filter injection - strip all special PostgREST characters
      const sanitized = sanitizePostgrestSearch(safeSearch);
      if (sanitized) {
        // Use proper parameter escaping with encodeURIComponent
        query = query.or(bookingSearchOrFilter(sanitized));
      }
    }
    if (limitParam) {
      const limit = Math.min(Math.max(1, parseInt(limitParam, 10) || 50), 200);
      query = query.limit(limit);
    } else if (offset === null) {
      // Calendar-style range queries need more rows than the default 50
      if (fromDate && toDate && isAdmin) {
        query = query.limit(200);
      } else {
        query = query.limit(50);
      }
    }

    // Apply sorting (default: created_at DESC)
    query = query.order(sortColumn, { ascending: isAscending });

    // Apply pagination if page is provided
    if (offset !== null) {
      query = query.range(offset, offset + perPage - 1);
    }

    const { data: bookings, error, count } = await query;

    if (error) {
      logger.error("Bookings fetch error:", error);
      return NextResponse.json(
        { success: false, message: "Failed to fetch bookings" },
        { status: 500 }
      );
    }

    const today = getBusinessTodayYyyyMmDd();

    let enriched = (bookings || []).map((b) => {
      const v = b.vehicles as unknown as { year: number; make: string; model: string } | null;
      const { vehicles: _v, ...rest } = b;
      const overdueFields = enrichBookingOverdueFields(
        {
          pickup_date: b.pickup_date,
          return_date: b.return_date,
          status: b.status,
          total_price: b.total_price,
          deposit: b.deposit,
          admin_notes: b.admin_notes,
        },
        today
      );
      const row = {
        ...rest,
        vehicleName: v ? getVehicleDisplayName(v) : "Unknown Vehicle",
        customerName: b.customer_name || "Guest",
        ...overdueFields,
      };
      // Only managers are gated here; admins and the booking's own customer
      // keep full visibility of their data.
      return isManager
        ? redactBookingFinancials(row, canViewBookingFinancials("manager", b))
        : row;
    });

    if (hasDateRange) {
      const rangeStart = fromDate || "1970-01-01";
      const rangeEnd = toDate || "9999-12-31";
      enriched = enriched.filter((b) =>
        bookingIntersectsRange(
          {
            pickup_date: b.pickup_date,
            return_date: b.return_date,
            admin_notes: b.admin_notes,
            status: b.status,
          },
          rangeStart,
          rangeEnd,
          today
        )
      );
    }

    // Handle pagination response
    if (page !== null && offset !== null) {
      const total = hasDateRange ? enriched.length : count || 0;
      const pageSlice = hasDateRange
        ? enriched.slice(offset, offset + perPage)
        : enriched;
      const totalPages = Math.max(1, Math.ceil(total / perPage));
      return NextResponse.json({
        data: isAdmin || isManager ? await withCustomerIdPhotos(supabase, pageSlice) : pageSlice,
        success: true,
        total,
        page,
        totalPages,
      }, {
        headers: {
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ data: isAdmin || isManager ? await withCustomerIdPhotos(supabase, enriched) : enriched, success: true }, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}

export async function POST(request: NextRequest) {
  const supabase = getServiceSupabase();
  try {
    const auth = await getAuthFromRequest(request);
    const isAdminUser = auth?.role === "admin";
    const isManagerUser = auth?.role === "manager";

    if (isManagerUser && !isManagerFeatureEnabled("managerBookingWrite")) {
      return NextResponse.json(
        { success: false, message: "Manager booking write is currently disabled." },
        { status: 403 }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, message: "Invalid JSON body" }, { status: 400 });
    }

    // Validate required fields
    if (!body.vehicleId || !body.pickupDate || !body.returnDate) {
      return NextResponse.json({ success: false, message: "vehicleId, pickupDate, and returnDate are required" }, { status: 400 });
    }
    if (!isYyyyMmDd(body.pickupDate) || !isYyyyMmDd(body.returnDate)) {
      return NextResponse.json(
        { success: false, message: "pickupDate and returnDate must be valid dates in YYYY-MM-DD format" },
        { status: 400 },
      );
    }
    if (!isoDateOrderingOk(body.pickupDate, body.returnDate)) {
      return NextResponse.json(
        { success: false, message: "returnDate must be on or after pickupDate" },
        { status: 400 },
      );
    }
    if (
      !isAdminUser &&
      !isManagerUser &&
      !publicPickupMeetsMinimumAdvance(body.pickupDate, body.pickupTime)
    ) {
      return NextResponse.json(
        { success: false, message: PUBLIC_BOOKING_ADVANCE_ERROR },
        { status: 400 },
      );
    }

    // Validate totalPrice is numeric if provided
    if (body.totalPrice !== undefined && (typeof body.totalPrice !== "number" || !Number.isFinite(body.totalPrice) || body.totalPrice < 0)) {
      return NextResponse.json({ success: false, message: "totalPrice must be a non-negative number" }, { status: 400 });
    }

    // Validate extras is an array of valid strings
    if (body.extras !== undefined) {
      if (!Array.isArray(body.extras)) {
        return NextResponse.json({ success: false, message: "extras must be an array" }, { status: 400 });
      }
      if (!body.extras.every((extra: any) => typeof extra === "string")) {
        return NextResponse.json({ success: false, message: "all extras must be strings" }, { status: 400 });
      }
    }

    if (await blocksNewTrip(supabase, String(body.vehicleId), body.returnDate)) {
      return NextResponse.json({ success: false, message: NOT_IN_SERVICE_MESSAGE }, { status: 409 });
    }

    // Double-booking check — admins and managers can bypass (overbook); customers/public use strict checks
    const canBypassOverlap = isAdminUser || isManagerUser;
    if (!canBypassOverlap && body.vehicleId && body.pickupDate && body.returnDate) {
      const overlap = await checkBookingOverlap(
        supabase,
        body.vehicleId,
        body.pickupDate,
        body.returnDate,
        body.pickupTime || null,
        body.returnTime || null,
      );
      if (overlap) return overlap;
    }

    const bookingId = "bk" + crypto.randomUUID().replace(/-/g, "").slice(0, 7);

    // Normalize email for consistent matching
    // Accept both nested customerDetails (public booking flow) and flat keys (admin create form)
    const rawEmail = body.customerDetails?.email || body.customerEmail || null;
    const normalizedEmail = rawEmail?.toLowerCase().trim() || null;

    // If customer details provided, find or create customer in the customers table
    let customerId = body.customerId || null;
    if (!customerId && normalizedEmail) {
      const customerEmail = normalizedEmail;
      const customerName = (body.customerDetails?.name || body.customerName || "Customer").slice(0, 100);
      const customerPhone = (body.customerDetails?.phone || body.customerPhone || "").slice(0, 20);

      // Check if customer already exists
      const { data: existingCustomer } = await supabase
        .from("customers")
        .select("id")
        .eq("email", customerEmail)
        .maybeSingle();

      if (existingCustomer) {
        customerId = existingCustomer.id;
        // Update name/phone if they were previously empty
        const { error: updateErr } = await supabase
          .from("customers")
          .update({
            name: customerName,
            ...(customerPhone ? { phone: customerPhone } : {}),
          })
          .eq("id", existingCustomer.id);
        if (updateErr) logger.warn("Failed to update existing customer info:", updateErr);
      } else {
        // Create new customer (with try-catch for race condition handling)
        const newCustId = "c_" + crypto.randomUUID();
        try {
          const { data: newCustomer, error: insertErr } = await supabase
            .from("customers")
            .insert({
              id: newCustId,
              name: customerName,
              email: customerEmail,
              phone: customerPhone,
              role: "customer",
            })
            .select("id")
            .maybeSingle();

          if (insertErr) {
            if (insertErr.code === "23505") {
              // Unique constraint violation on email — fetch the existing customer
              const { data: existingCust } = await supabase
                .from("customers")
                .select("id")
                .eq("email", customerEmail)
                .maybeSingle();
              customerId = existingCust?.id || newCustId;
            } else {
              logger.error("Customer insert error:", insertErr);
              throw insertErr;
            }
          } else if (newCustomer) {
            customerId = newCustomer.id;
          }
        } catch (err) {
          if (err && typeof err === 'object' && 'code' in err && (err as any).code === "23505") {
            // Race condition: another request inserted the same email, fetch it
            const { data: existingCust } = await supabase
              .from("customers")
              .select("id")
              .eq("email", customerEmail)
              .maybeSingle();
            customerId = existingCust?.id || newCustId;
          } else {
            throw err;
          }
        }
      }
    }

    // If admin provided customerId but no email, look up the customer's email for consistent matching
    let bookingEmail = normalizedEmail;
    let bookingName = body.customerDetails?.name || body.customerName || null;
    let bookingPhone = body.customerDetails?.phone || body.customerPhone || null;
    if (customerId && !bookingEmail) {
      const { data: custLookup } = await supabase
        .from("customers")
        .select("email, name, phone")
        .eq("id", customerId)
        .maybeSingle();
      if (custLookup) {
        bookingEmail = custLookup.email?.toLowerCase().trim() || null;
        if (!bookingName) bookingName = custLookup.name;
        if (!bookingPhone) bookingPhone = custLookup.phone;
      }
    }

    // Bookings always start as "pending" — cannot be confirmed until agreement is signed
    const bookingStatus = "pending";

    // Re-check for overlaps immediately before insert to minimize race condition window
    if (!canBypassOverlap && body.vehicleId && body.pickupDate && body.returnDate) {
      const finalOverlap = await checkBookingOverlap(
        supabase,
        body.vehicleId,
        body.pickupDate,
        body.returnDate,
        body.pickupTime || null,
        body.returnTime || null,
      );
      if (finalOverlap) return finalOverlap;
    }

    const originChannel = isManagerUser
      ? "manager_panel"
      : isAdminUser
        ? "admin_panel"
        : "public_checkout";
    const createdByRole = auth?.role || "customer";
    const createdByUserId = auth?.sub || null;
    const rawAdminNotes = typeof body.adminNotes === "string" ? body.adminNotes.trim() : "";
    const normalizedNotes = rawAdminNotes
      ? (() => {
          const existingMeta = parseRecurringBookingMeta(rawAdminNotes);
          return upsertRecurringBookingMeta(rawAdminNotes, {
            isRecurringLongTerm: existingMeta.isRecurringLongTerm,
            periodType: existingMeta.periodType,
            weeklyDueDay: existingMeta.weeklyDueDay,
          });
        })()
      : null;

    const { error } = await supabase.from("bookings").insert({
      id: bookingId,
      customer_id: customerId,
      vehicle_id: body.vehicleId,
      customer_name: bookingName,
      customer_email: bookingEmail,
      customer_phone: bookingPhone,
      pickup_date: body.pickupDate,
      return_date: body.returnDate,
      pickup_time: body.pickupTime || null,
      return_time: body.returnTime || null,
      extras: Array.isArray(body.extras) ? body.extras : [],
      total_price: body.totalPrice ?? 0,
      deposit: body.deposit ?? 0,
      status: bookingStatus,
      signed_name: body.signedName || null,
      agreement_signed_at: null,
      insurance_proof_url: body.insuranceProofUrl || null,
      insurance_opted_out: body.insuranceOptedOut || false,
      pickup_location_id: body.pickup_location_id || body.pickupLocationId || null,
      return_location_id: body.return_location_id || body.returnLocationId || null,
      location_surcharge: body.location_surcharge || body.locationSurcharge || 0,
      admin_notes: normalizedNotes,
      origin_channel: originChannel,
      created_by_role: createdByRole,
      created_by_user_id: createdByUserId,
    });

    if (error) {
      logger.error("Create booking error:", error);
      return NextResponse.json(
        { success: false, message: "Failed to create booking" },
        { status: 500 }
      );
    }

    // Queue as soon as the row exists so later email/vehicle failures still sync.
    queueGoogleCalendarBookingSync(bookingId);

    // Resolved customer email on the booking row (includes customerId lookup when body had no email)
    const notifyEmail = bookingEmail?.trim() || null;
    const displayName = (bookingName || body.customerDetails?.name || body.customerName || "Customer").slice(0, 100);

    let vehicleName = "Vehicle";
    let needsPassword = false;

    if (body.vehicleId || notifyEmail) {
      // Vehicle fetch
      const vehiclePromise = body.vehicleId
        ? Promise.resolve(
            supabase.from("vehicles").select("year, make, model").eq("id", body.vehicleId).maybeSingle()
          ).then((res) => res.data as { year: string; make: string; model: string } | null)
        : Promise.resolve(null as { year: string; make: string; model: string } | null);

      // Customer password check
      const custPromise = notifyEmail
        ? Promise.resolve(
            supabase.from("customers").select("password_hash").eq("email", notifyEmail.toLowerCase().trim()).maybeSingle()
          ).then((res) => res.data as { password_hash: string } | null)
        : Promise.resolve(null as { password_hash: string } | null);

      const [vehicle, cust] = await Promise.all([vehiclePromise, custPromise]);

      if (!vehicle) {
        return NextResponse.json(
          { success: false, message: "Vehicle not found" },
          { status: 404 }
        );
      }

      if (vehicle) vehicleName = getVehicleDisplayName(vehicle);
      needsPassword = !cust?.password_hash;
    }

    // Send emails for new bookings when we have a customer email (body or customer record)
    if (notifyEmail) {
      const emailData = {
        bookingId,
        customerName: displayName,
        customerEmail: notifyEmail,
        vehicleName,
        pickupDate: body.pickupDate,
        returnDate: body.returnDate,
        pickupTime: body.pickupTime || null,
        returnTime: body.returnTime || null,
        totalPrice: body.totalPrice ?? 0,
        deposit: body.deposit ?? 0,
        needsPassword,
        pendingEmailVariant: isAdminUser || isManagerUser ? ("staff" as const) : ("default" as const),
      };

      // New bookings always start as pending
      sendBookingPendingEmail(emailData).catch(logger.error);
      // Dedicated sign link + details (matches checkout / confirmation flows)
      sendBookingSignAgreement(emailData).catch(logger.error);
      // Always notify admin of new booking
      sendAdminNewBooking(emailData).catch(logger.error);
    }

    // Notify the vehicle's owner (if any) about the new booking.
    notifyVehicleOwner(
      body.vehicleId,
      "booking_created",
      "New booking",
      `${vehicleName} booked ${body.pickupDate} → ${body.returnDate}.`,
      bookingId
    ).catch(logger.error);

    return NextResponse.json(
      { data: { id: bookingId, customer_id: customerId }, success: true },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}

// PATCH - Update booking (status change OR field edits)
export async function PATCH(request: NextRequest) {
  const supabase = getServiceSupabase();

  // Require admin authorization for field updates
  let auth: TokenPayload | null = null;
  try {
    auth = await getAuthFromRequest(request);
  } catch {
    auth = null;
  }

  if (!auth || (auth.role !== "admin" && auth.role !== "manager")) {
    return NextResponse.json(
      { success: false, message: "Staff authorization required" },
      { status: 403 }
    );
  }

  // Separate JSON parsing from logic
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid JSON" },
      { status: 400 }
    );
  }

  // Validate body is a non-null object
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { success: false, message: "Request body must be a JSON object" },
      { status: 400 }
    );
  }

  try {
    const { bookingId } = body;

    if (!bookingId) {
      return NextResponse.json(
        { success: false, message: "Missing bookingId" },
        { status: 400 }
      );
    }

    // Fetch booking details before updating (for emails and comparison)
    const { data: booking } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { success: false, message: "Booking not found" },
        { status: 404 }
      );
    }

    const isManagerEditor = auth.role === "manager";
    if (isManagerEditor && !canManageBooking(auth.role, booking, auth.sub)) {
      return NextResponse.json(
        { success: false, message: "You do not have permission to update this booking" },
        { status: 403 }
      );
    }

    // Build update object — only include fields that were actually sent
    const updateFields: Record<string, any> = {};
    let recurringPeriodAction: {
      kind: "advanced" | "continued";
      from: string;
      to: string;
    } | null = null;

    if (body.advanceRecurringPeriod === true) {
      const stagedReturn = getStagedRecurringReturnDate(
        booking.return_date,
        booking.admin_notes
      );
      if (stagedReturn) {
        updateFields.return_date = stagedReturn;
        recurringPeriodAction = {
          kind: "advanced",
          from: booking.return_date,
          to: stagedReturn,
        };
      }
    }

    if (body.continueRecurringPeriod === true) {
      if (auth.role !== "admin") {
        return NextResponse.json(
          { success: false, message: "Only admins can continue a recurring period" },
          { status: 403 }
        );
      }
      if (!["confirmed", "active"].includes(booking.status)) {
        return NextResponse.json(
          { success: false, message: "Only confirmed or active bookings can continue" },
          { status: 400 }
        );
      }
      const nextReturn = getNextRecurringPeriodEnd(
        booking.return_date,
        booking.admin_notes
      );
      if (!nextReturn) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Booking is not a configured recurring long-term rental (daily, or weekly with due day)",
          },
          { status: 400 }
        );
      }
      updateFields.return_date = nextReturn;
      recurringPeriodAction = {
        kind: "continued",
        from: booking.return_date,
        to: nextReturn,
      };
    }

    if (body.status !== undefined) {
      const gateError = await tripPhotoGateError(supabase, booking, body.status);
      if (gateError) {
        return NextResponse.json({ success: false, message: gateError, code: "TRIP_PHOTOS_REQUIRED" }, { status: 409 });
      }
      updateFields.status = body.status;
    }
    if (body.customer_id !== undefined) updateFields.customer_id = body.customer_id;
    if (body.customer_name !== undefined) updateFields.customer_name = body.customer_name;
    if (body.customer_email !== undefined) {
      // Validate email format before updating
      if (!isValidEmailFormat(body.customer_email)) {
        return NextResponse.json(
          { success: false, message: "Invalid email format" },
          { status: 400 }
        );
      }
      updateFields.customer_email = body.customer_email;
    }
    if (body.customer_phone !== undefined) updateFields.customer_phone = body.customer_phone;
    if (body.vehicle_id !== undefined) updateFields.vehicle_id = body.vehicle_id;
    if (body.pickup_date !== undefined) updateFields.pickup_date = body.pickup_date;
    if (body.return_date !== undefined) updateFields.return_date = body.return_date;
    if (body.pickup_time !== undefined) updateFields.pickup_time = body.pickup_time;
    if (body.return_time !== undefined) updateFields.return_time = body.return_time;
    if (body.total_price !== undefined) updateFields.total_price = body.total_price;
    if (body.deposit !== undefined) updateFields.deposit = body.deposit;
    if (body.extras !== undefined) updateFields.extras = body.extras;
    if (body.insurance_opted_out !== undefined) updateFields.insurance_opted_out = body.insurance_opted_out;
    if (body.admin_notes !== undefined && !isManagerEditor) {
      const incomingMeta = parseRecurringBookingMeta(
        typeof body.admin_notes === "string" ? body.admin_notes : ""
      );
      const periodType =
        incomingMeta.periodType === "daily" ? "daily" : "weekly";
      if (
        incomingMeta.isRecurringLongTerm &&
        periodType === "weekly" &&
        !incomingMeta.weeklyDueDay
      ) {
        return NextResponse.json(
          { success: false, message: "Weekly due day is required for weekly recurring long-term bookings" },
          { status: 400 }
        );
      }
      updateFields.admin_notes = upsertRecurringBookingMeta(body.admin_notes, {
        isRecurringLongTerm: incomingMeta.isRecurringLongTerm,
        periodType: incomingMeta.isRecurringLongTerm ? periodType : undefined,
        weeklyDueDay:
          incomingMeta.isRecurringLongTerm && periodType === "weekly"
            ? incomingMeta.weeklyDueDay
            : undefined,
      });
    }
    if (body.payment_method !== undefined) updateFields.payment_method = body.payment_method;
    if (body.pickup_location_id !== undefined) updateFields.pickup_location_id = body.pickup_location_id;
    if (body.pickup_location_name !== undefined) updateFields.pickup_location_name = body.pickup_location_name;
    if (body.return_location_id !== undefined) updateFields.return_location_id = body.return_location_id;
    if (body.return_location_name !== undefined) updateFields.return_location_name = body.return_location_name;
    if (body.location_surcharge !== undefined) updateFields.location_surcharge = body.location_surcharge;
    // Admin-only: grant/revoke a manager's financial visibility for THIS booking.
    // Managers can never set this (the `!isManagerEditor` guard); it is also
    // excluded from the manager allow-list below as defense in depth.
    if (body.manager_financial_access !== undefined && !isManagerEditor) {
      updateFields.manager_financial_access = body.manager_financial_access === true;
    }

    // Moving a trip onto an archived or sold vehicle is blocked, same as creating one.
    if (
      body.vehicle_id !== undefined &&
      String(body.vehicle_id) !== String(booking.vehicle_id) &&
      (await blocksNewTrip(
        supabase,
        String(body.vehicle_id),
        String(updateFields.return_date ?? booking.return_date ?? "")
      ))
    ) {
      return NextResponse.json({ success: false, message: NOT_IN_SERVICE_MESSAGE }, { status: 409 });
    }

    if (Object.keys(updateFields).length === 0) {
      return NextResponse.json(
        { success: false, message: "No fields to update" },
        { status: 400 }
      );
    }

    if (isManagerEditor) {
      const allowedManagerFields = new Set([
        "status",
        "customer_name",
        "customer_email",
        "customer_phone",
        "vehicle_id",
        "pickup_date",
        "return_date",
        "pickup_time",
        "return_time",
        "extras",
        "pickup_location_id",
        "pickup_location_name",
        "return_location_id",
        "return_location_name",
      ]);
      // Financial fields are only editable by a manager when an admin has
      // granted financial access for this specific booking.
      if (canViewBookingFinancials("manager", booking)) {
        allowedManagerFields.add("total_price");
        allowedManagerFields.add("deposit");
        allowedManagerFields.add("location_surcharge");
      }
      for (const key of Object.keys(updateFields)) {
        if (!allowedManagerFields.has(key)) {
          return NextResponse.json(
            { success: false, message: `Managers cannot update ${key}` },
            { status: 403 }
          );
        }
      }
    }

    // Validate status transitions — shared rules in @/lib/bookings
    if (updateFields.status && updateFields.status !== booking.status) {
      const patch = validateBookingStatusPatch({
        currentStatus: booking.status,
        newStatus: updateFields.status,
        agreementSignedAt: booking.agreement_signed_at,
      });
      if (!patch.ok) {
        return NextResponse.json({ success: false, message: patch.message }, { status: 400 });
      }
    }

    const schedulingKeys = ["vehicle_id", "pickup_date", "return_date", "pickup_time", "return_time"] as const;
    const scheduleChanged = schedulingKeys.some((k) => updateFields[k] !== undefined && updateFields[k] !== booking[k]);
    const staffTouchesSchedule =
      (auth.role === "admin" || isManagerEditor) &&
      schedulingKeys.some((k) => updateFields[k] !== undefined);

    if (staffTouchesSchedule) {
      const pu = String(updateFields.pickup_date ?? booking.pickup_date);
      const rd = String(updateFields.return_date ?? booking.return_date);

      if (!isYyyyMmDd(pu) || !isYyyyMmDd(rd)) {
        return NextResponse.json(
          { success: false, message: "pickup_date and return_date must be valid dates in YYYY-MM-DD format" },
          { status: 400 },
        );
      }
      if (!isoDateOrderingOk(pu, rd)) {
        return NextResponse.json(
          { success: false, message: "return_date must be on or after pickup_date" },
          { status: 400 },
        );
      }
    }

    // Admins and managers can change dates on any booking — skip overlap check for PATCH (staff can overbook)

    const { error } = await supabase
      .from("bookings")
      .update(updateFields)
      .eq("id", bookingId);

    if (error) {
      logger.error("Update booking error:", error);
      return NextResponse.json(
        { success: false, message: "Failed to update booking" },
        { status: 500 }
      );
    }

    if (recurringPeriodAction) {
      await supabase.from("booking_activity").insert({
        booking_id: bookingId,
        action:
          recurringPeriodAction.kind === "continued"
            ? "recurring_period_continued"
            : "recurring_period_advanced",
        details: {
          original_return_date: recurringPeriodAction.from,
          new_return_date: recurringPeriodAction.to,
        },
        performed_by: auth.email || auth.sub,
      });
    }

    // If status changed to cancelled, delete manual blocked dates only (do not remove Turo trips).
    if (updateFields.status === "cancelled" && booking.vehicle_id && booking.pickup_date && booking.return_date) {
      const { error: blockedErr } = await supabase
        .from("blocked_dates")
        .delete()
        .eq("vehicle_id", booking.vehicle_id)
        .eq("source", "manual")
        .gte("end_date", booking.pickup_date)
        .lte("start_date", booking.return_date);
      if (blockedErr) {
        logger.error("Failed to delete blocked dates during cancellation:", blockedErr);
      }
    }

    // Detect if customer email was changed
    const emailChanged = updateFields.customer_email &&
      updateFields.customer_email.toLowerCase().trim() !== (booking.customer_email || "").toLowerCase().trim();
    const statusChanged = body.status && body.status !== booking.status;
    const emailAddress = updateFields.customer_email || booking.customer_email;

    if ((statusChanged || emailChanged) && emailAddress) {
      let vehicleName = "Vehicle";
      const vId = updateFields.vehicle_id || booking.vehicle_id;
      if (vId) {
        const { data: vehicle } = await supabase
          .from("vehicles")
          .select("year, make, model")
          .eq("id", vId)
          .maybeSingle();
        if (vehicle) vehicleName = getVehicleDisplayName(vehicle);
      }

      // Check if the (new) customer needs a password
      let needsPassword = false;
      const lookupEmail = emailAddress.toLowerCase().trim();
      const { data: cust } = await supabase
        .from("customers")
        .select("password_hash")
        .eq("email", lookupEmail)
        .maybeSingle();
      needsPassword = !cust?.password_hash;

      const emailData = {
        bookingId: booking.id,
        customerName: updateFields.customer_name || booking.customer_name || "Customer",
        customerEmail: emailAddress,
        vehicleName,
        pickupDate: updateFields.pickup_date ?? booking.pickup_date,
        returnDate: updateFields.return_date ?? booking.return_date,
        pickupTime: updateFields.pickup_time ?? booking.pickup_time ?? null,
        returnTime: updateFields.return_time ?? booking.return_time ?? null,
        totalPrice: updateFields.total_price ?? booking.total_price ?? 0,
        deposit: updateFields.deposit ?? booking.deposit ?? 0,
        needsPassword,
      };

      if (body.status === "cancelled") {
        sendCancellationEmail(emailData).catch(logger.error);
      } else if (emailChanged) {
        // Email was changed — send confirmation to the new email address
        // so the new recipient knows about their booking and can set up their password
        sendBookingConfirmationWithAgreement(emailData).catch(logger.error);
      } else if (body.status === "confirmed" && booking.status === "pending") {
        sendBookingConfirmationWithAgreement(emailData).catch(logger.error);
      }
    }

    // If email changed, also find-or-create the customer record for the new email
    if (emailChanged && emailAddress) {
      const newEmail = emailAddress.toLowerCase().trim();
      const custName = (updateFields.customer_name || booking.customer_name || "Customer").slice(0, 100);
      const custPhone = (updateFields.customer_phone || booking.customer_phone || "").slice(0, 20);

      const { data: existingCust } = await supabase
        .from("customers")
        .select("id")
        .eq("email", newEmail)
        .maybeSingle();

      if (existingCust) {
        // Link booking to existing customer
        await supabase.from("bookings").update({ customer_id: existingCust.id }).eq("id", bookingId);
      } else {
        // Create new customer for this email
        const newCustId = "c_" + crypto.randomUUID();
        const { data: newCust } = await supabase
          .from("customers")
          .insert({
            id: newCustId,
            name: custName,
            email: newEmail,
            phone: custPhone,
            role: "customer",
          })
          .select("id")
          .maybeSingle();
        if (newCust) {
          await supabase.from("bookings").update({ customer_id: newCust.id }).eq("id", bookingId);
        }
      }
    }

    // If agreement is already signed and trip schedule changed, rebuild agreement with same signatures.
    if (scheduleChanged && booking.agreement_signed_at) {
      try {
        await regenerateSignedAgreementForBooking(supabase, {
          ...booking,
          ...updateFields,
          id: bookingId,
          agreement_signed_at: booking.agreement_signed_at,
          signed_name: booking.signed_name,
        });
      } catch (regenErr) {
        logger.error("Signed agreement refresh failed after schedule update:", regenErr);
      }
    }

    // Notify the vehicle's owner about a cancellation or modification.
    const notifyVehicleId = (updateFields.vehicle_id as string) || booking.vehicle_id;
    if (updateFields.status === "cancelled" && booking.status !== "cancelled") {
      notifyVehicleOwner(
        notifyVehicleId,
        "booking_cancelled",
        "Booking cancelled",
        `Booking ${bookingId} was cancelled.`,
        bookingId
      ).catch(logger.error);
    } else if (scheduleChanged || statusChanged) {
      notifyVehicleOwner(
        notifyVehicleId,
        "booking_modified",
        "Booking updated",
        `Booking ${bookingId} was modified.`,
        bookingId
      ).catch(logger.error);
    }

    // Re-fetch the full updated booking to return to the client
    const { data: updatedBooking } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    // Strip financial fields from the response for managers without access so
    // the PATCH return value can't be used to read hidden financials.
    const responseData =
      auth.role === "manager" && updatedBooking
        ? redactBookingFinancials(
            updatedBooking as Record<string, unknown>,
            canViewBookingFinancials("manager", updatedBooking)
          )
        : updatedBooking;

    if (updatedBooking?.id) {
      queueGoogleCalendarBookingSync(String(updatedBooking.id));
    }

    return NextResponse.json({ success: true, message: "Booking updated", data: responseData });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}
