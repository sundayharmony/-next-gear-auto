import { escapeLike } from "@/lib/db/escape-like";
import { findIdPhotosOnFile, saveIdPhotosToProfile } from "@/lib/customers/id-on-file";
import { NextResponse, NextRequest } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import {
  sendBookingPendingApprovalEmail,
  sendAdminBookingApprovalNeeded,
} from "@/lib/email/mailer";
import { logger } from "@/lib/utils/logger";
import { calculateRentalHours, calculatePricing } from "@/lib/utils/price-calculator";
import { checkoutLimiter, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  escapeHtml,
  isValidEmailFormat,
  stripHtmlAngleBrackets,
} from "@/lib/utils/validation";
import { logBookingEvent } from "@/lib/booking/booking-events";
import { checkBookingOverlap } from "@/lib/utils/booking-overlap";
import { readOutOfService } from "@/lib/vehicles/service-status";
import { isYyyyMmDd, isoDateOrderingOk } from "@/lib/utils/booking-dates";
import { resolveCheckoutCustomer } from "@/lib/bookings/resolve-guest-checkout-customer";
import { queueGoogleCalendarBookingSync } from "@/lib/integrations/google-calendar/hooks";
import { getAuthFromRequest } from "@/lib/auth/jwt";
import {
  PUBLIC_BOOKING_ADVANCE_ERROR,
  publicPickupMeetsMinimumAdvance,
} from "@/lib/booking/public-booking-guards";
import {
  validateAndApplyPromo,
  type PromoCodeRow,
} from "@/lib/promo-codes/promo-integrity";
import {
  clampCreditApplication,
  getCustomerCreditBalance,
} from "@/lib/referrals/customer-credits";
import extrasData from "@/data/extras.json";
import { LEGACY_COVERAGE_EXTRA_ID } from "@/lib/extras-policy";
import type { BookingExtra } from "@/lib/types";

export async function POST(request: NextRequest) {
  // ─── Rate limiting (Bug 16) ─────────────────────────────────────────
  const ip = getClientIp(request);
  const rateCheck = await checkoutLimiter.check(ip);
  if (!rateCheck.allowed) {
    return rateLimitResponse(rateCheck.resetAt);
  }

    const supabase = getServiceSupabase();
  try {
    let auth: Awaited<ReturnType<typeof getAuthFromRequest>> | null = null;
    try {
      auth = await getAuthFromRequest(request);
    } catch {
      auth = null;
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid JSON" },
        { status: 400 }
      );
    }

    // Fix 2: Validate body is an object and has required fields with correct types
    if (typeof body !== 'object' || body === null) {
      return NextResponse.json(
        { success: false, message: "Request body must be a valid JSON object" },
        { status: 400 }
      );
    }

    const {
      vehicleId,
      vehicleName,
      pickupDate,
      returnDate,
      pickupTime,
      returnTime,
      extras,
      customerDetails,
      totalPrice,
      deposit,
      signedName,
      promoCode,
      insuranceProofUrl,
      insuranceOptedOut,
      idDocumentUrl,
      idDocumentBackUrl,
      pickupLocationId,
      returnLocationId,
      pickupLocationName,
      returnLocationName,
      locationSurcharge,
      creditToApply: creditToApplyRaw,
    } = body;

    // Validate required field types
    if (typeof customerDetails !== 'object' || customerDetails === null) {
      return NextResponse.json(
        { success: false, message: "customerDetails must be a valid object" },
        { status: 400 }
      );
    }

    if (typeof totalPrice !== 'undefined' && typeof totalPrice !== 'number') {
      return NextResponse.json(
        { success: false, message: "totalPrice must be a number" },
        { status: 400 }
      );
    }

    if (!vehicleId || !pickupDate || !returnDate || !customerDetails?.email) {
      return NextResponse.json(
        { success: false, message: "Missing required fields" },
        { status: 400 }
      );
    }

    if (!pickupDate || !returnDate || typeof pickupDate !== 'string' || typeof returnDate !== 'string') {
      return NextResponse.json(
        { success: false, message: "Pickup and return dates must be non-empty strings" },
        { status: 400 }
      );
    }

    // Type guard: ensure dates are strings before calling .includes()
    if (typeof pickupDate !== "string" || typeof returnDate !== "string") {
      return NextResponse.json(
        { success: false, message: "Pickup and return dates must be strings" },
        { status: 400 }
      );
    }

    if (!pickupDate.includes("T") && !returnDate.includes("T")) {
      if (!isYyyyMmDd(pickupDate) || !isYyyyMmDd(returnDate)) {
        return NextResponse.json(
          { success: false, message: "Pickup and return dates must be valid YYYY-MM-DD values" },
          { status: 400 },
        );
      }
      if (!isoDateOrderingOk(pickupDate, returnDate)) {
        return NextResponse.json(
          { success: false, message: "Return date must be on or after pickup date" },
          { status: 400 },
        );
      }
    }

    // Validate dates — incorporate pickupTime/returnTime so same-day duration checks work
    const pickupBase = pickupDate.includes("T") ? pickupDate : pickupDate + "T00:00:00";
    const returnBase = returnDate.includes("T") ? returnDate : returnDate + "T00:00:00";
    const pickup = new Date(pickupBase);
    const returnDt = new Date(returnBase);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (isNaN(pickup.getTime()) || isNaN(returnDt.getTime())) {
      return NextResponse.json(
        { success: false, message: "Invalid date format" },
        { status: 400 }
      );
    }

    if (pickup < today) {
      return NextResponse.json(
        { success: false, message: "Pickup date must be today or later" },
        { status: 400 }
      );
    }

    // Build full datetime using time strings (e.g. "10:00") when available
    const pickupFull = new Date(pickup);
    const returnFull = new Date(returnDt);
    if (typeof pickupTime === "string" && /^\d{1,2}:\d{2}$/.test(pickupTime)) {
      const [h, m] = pickupTime.split(":").map(Number);
      pickupFull.setHours(h, m, 0, 0);
    }
    if (typeof returnTime === "string" && /^\d{1,2}:\d{2}$/.test(returnTime)) {
      const [h, m] = returnTime.split(":").map(Number);
      returnFull.setHours(h, m, 0, 0);
    }

    if (!publicPickupMeetsMinimumAdvance(pickupDate, pickupTime)) {
      return NextResponse.json(
        { success: false, message: PUBLIC_BOOKING_ADVANCE_ERROR },
        { status: 400 },
      );
    }

    if (returnFull <= pickupFull) {
      return NextResponse.json(
        { success: false, message: "Return date/time must be after pickup date/time" },
        { status: 400 }
      );
    }

    // Minimum booking duration: 4 hours for same-day bookings
    const durationMs = returnFull.getTime() - pickupFull.getTime();
    const MIN_DURATION = 4 * 60 * 60 * 1000; // 4 hours
    const isSameDay = pickup.toDateString() === returnDt.toDateString();
    if (isSameDay && durationMs < MIN_DURATION) {
      return NextResponse.json(
        { success: false, message: "Minimum booking duration is 4 hours" },
        { status: 400 }
      );
    }

    // Validate email format
    if (!isValidEmailFormat(customerDetails.email)) {
      return NextResponse.json(
        { success: false, message: "Invalid email address" },
        { status: 400 }
      );
    }

    // Sanitize customer name
    // Fix 8: Check for empty string after sanitization
    const safeName = escapeHtml(stripHtmlAngleBrackets(customerDetails.name || "").trim()).slice(0, 100);

    // Ensure name is not empty after sanitization
    if (!safeName) {
      return NextResponse.json(
        { success: false, message: "Customer name cannot be empty" },
        { status: 400 }
      );
    }

    // Double-booking check — allow same-day turnovers with 60-minute gap
    const overlap = await checkBookingOverlap(supabase, vehicleId, pickupDate, returnDate, pickupTime ?? null, returnTime ?? null);
    if (overlap) {
      logBookingEvent("checkout_overlap", { vehicleId, phase: "initial" });
      return overlap;
    }

    // ── Server-side price recalculation ──────────────────────────────
    // Never trust client-supplied totalPrice. Recalculate from vehicle rate,
    // dates, selected extras, and validated promo code.
    const { data: vehicle, error: vehicleError } = await supabase
      .from("vehicles")
      .select("daily_rate, is_available, is_published, maintenance_status, specs")
      .eq("id", vehicleId)
      .maybeSingle();

    if (vehicleError) {
      logger.error("Checkout vehicle lookup error:", vehicleError);
      return NextResponse.json(
        { success: false, message: "Unable to verify vehicle" },
        { status: 500 }
      );
    }

    if (!vehicle) {
      return NextResponse.json(
        { success: false, message: "Vehicle not found" },
        { status: 404 }
      );
    }

    if (vehicle.is_available === false || vehicle.is_published === false || readOutOfService(vehicle.specs)) {
      return NextResponse.json(
        { success: false, message: "This vehicle is currently unavailable" },
        { status: 400 }
      );
    }

    if (
      vehicle.maintenance_status === "in-maintenance" ||
      vehicle.maintenance_status === "needs-service"
    ) {
      return NextResponse.json(
        { success: false, message: "This vehicle is currently in maintenance" },
        { status: 400 }
      );
    }

    const rentalHours = calculateRentalHours(pickupDate, returnDate, pickupTime, returnTime);
    const availableExtras = extrasData as BookingExtra[];

    // Map client extras to server-validated extras with correct prices
    const safeExtras = Array.isArray(extras) ? extras : [];
    const validatedExtras: BookingExtra[] = safeExtras.map((clientExtra: { id: string; selected?: boolean }) => {
      if (clientExtra.id === LEGACY_COVERAGE_EXTRA_ID) {
        // The coverage add-on is no longer sold (renters bring their own insurance). A stale
        // browser tab may still send it; never charge for it.
        logger.warn(`Checkout: retired coverage extra dropped (vehicle ${vehicleId})`);
        return null;
      }
      const serverExtra = availableExtras.find((e) => e.id === clientExtra.id);
      if (!serverExtra) {
        logger.warn(`Checkout: unknown extra ID "${clientExtra.id}" dropped (vehicle ${vehicleId})`);
        return null;
      }
      return { ...serverExtra, selected: clientExtra.selected ?? true };
    }).filter(Boolean) as BookingExtra[];

    let serverPricing = calculatePricing(rentalHours, vehicle.daily_rate, validatedExtras);

    // Apply promo code discount if provided. The client discount is intentionally
    // ignored: eligibility and value are derived entirely from current server data.
    let appliedPromoCode: string | null = null;
    let appliedDiscountAmount = 0;
    let appliedPromoOwnerId: string | null = null;
    if (promoCode) {
      // Validate promo code format before querying database
      if (typeof promoCode !== "string" || !/^[a-zA-Z0-9_-]{1,50}$/.test(promoCode)) {
        return NextResponse.json(
          { success: false, message: "Invalid promo code format" },
          { status: 400 }
        );
      }

      // Look up the promo code to get its actual discount value
      const { data: promo, error: promoError } = await supabase
        .from("promo_codes")
        .select("*")
        .ilike("code", escapeLike(promoCode))
        .maybeSingle();

      if (promoError) {
        logger.error("Checkout promo lookup error:", promoError);
        return NextResponse.json(
          { success: false, message: "Unable to verify promo code" },
          { status: 500 }
        );
      }

      if (!promo) {
        return NextResponse.json(
          { success: false, message: "Invalid promo code" },
          { status: 400 }
        );
      }

      const promoResult = validateAndApplyPromo(
        serverPricing,
        promo as PromoCodeRow,
        new Date(),
        { customerId: auth?.sub ?? null },
      );
      if (!promoResult.ok) {
        return NextResponse.json(
          { success: false, message: promoResult.message },
          { status: 400 }
        );
      }

      serverPricing = promoResult.pricing;
      appliedPromoCode = promo.code;
      appliedDiscountAmount = promoResult.pricing.discount?.discountAmount ?? 0;
      appliedPromoOwnerId =
        (promo as PromoCodeRow).owner_customer_id ?? null;
    }

    // Add location surcharge (validated against DB)
    // Fix 7: Verify location is active before charging - only active locations are queried
    let validatedSurcharge = 0;
    if (pickupLocationId || returnLocationId) {
      const locationIds = [pickupLocationId, returnLocationId].filter(Boolean);
      const { data: locations, error: locError } = await supabase
        .from("locations")
        .select("id, surcharge")
        .in("id", locationIds)
        .eq("is_active", true);  // Ensures only active locations are charged
      if (!locError && locations) {
        validatedSurcharge = locations.reduce((sum: number, loc: { surcharge: number }) => sum + (loc.surcharge || 0), 0);
        validatedSurcharge = Math.round(validatedSurcharge * 100) / 100;
      }
      serverPricing = {
        ...serverPricing,
        total: Math.round((serverPricing.total + validatedSurcharge) * 100) / 100,
        subtotal: Math.round((serverPricing.subtotal + validatedSurcharge) * 100) / 100
      };
    }

    const serverTotalBeforeCredit = Math.round(serverPricing.total * 100) / 100;

    // 1. Resolve customer — guests with a matching email reuse saved profile data
    let authForCustomer: Awaited<ReturnType<typeof getAuthFromRequest>> | null = auth;
    try {
      if (!authForCustomer) {
        authForCustomer = await getAuthFromRequest(request);
      }
    } catch {
      authForCustomer = null;
    }

    const customerResolution = await resolveCheckoutCustomer(
      supabase,
      {
        name: safeName,
        email: customerDetails.email,
        phone: customerDetails.phone || "",
        dob: customerDetails.dob || "",
      },
      authForCustomer
    );

    if (!customerResolution.ok) {
      return NextResponse.json(
        { success: false, message: customerResolution.message },
        { status: customerResolution.status }
      );
    }

    const {
      customerId,
      name: bookingCustomerName,
      email: bookingCustomerEmail,
      phone: bookingCustomerPhone,
      needsPassword,
      matchedExisting,
    } = customerResolution.customer;

    if (
      appliedPromoOwnerId &&
      appliedPromoOwnerId === customerId
    ) {
      return NextResponse.json(
        { success: false, message: "You cannot use your own referral code" },
        { status: 400 },
      );
    }

    const creditToApply =
      typeof creditToApplyRaw === "number" && Number.isFinite(creditToApplyRaw)
        ? Math.max(0, creditToApplyRaw)
        : 0;

    // A signed-in customer who already has a front-of-license photo on file doesn't re-upload it.
    // Same for the back: reuse what is on file, otherwise store the new upload on the profile below.
    const isOwnAccount = Boolean(authForCustomer?.sub && authForCustomer.sub === customerId);
    const newFrontUrl: string | null = idDocumentUrl || null;
    const newBackUrl: string | null = typeof idDocumentBackUrl === "string" && idDocumentBackUrl ? idDocumentBackUrl : null;
    let effectiveIdDocumentUrl: string | null = newFrontUrl;
    let effectiveIdBackUrl: string | null = newBackUrl;
    if (isOwnAccount && (!effectiveIdDocumentUrl || !effectiveIdBackUrl)) {
      const onFile = await findIdPhotosOnFile(supabase, customerId);
      effectiveIdDocumentUrl = effectiveIdDocumentUrl || onFile.front;
      effectiveIdBackUrl = effectiveIdBackUrl || onFile.back;
    }

    let creditApplied = 0;
    if (creditToApply > 0) {
      if (!authForCustomer?.sub) {
        return NextResponse.json(
          { success: false, message: "Sign in to use account credit" },
          { status: 401 },
        );
      }
      if (authForCustomer.sub !== customerId) {
        return NextResponse.json(
          { success: false, message: "Account credit can only be used on your own bookings" },
          { status: 403 },
        );
      }

      const availableBalance = await getCustomerCreditBalance(supabase, customerId);
      creditApplied = clampCreditApplication(
        creditToApply,
        availableBalance,
        serverTotalBeforeCredit,
      );

      if (creditApplied <= 0) {
        return NextResponse.json(
          { success: false, message: "Insufficient account credit" },
          { status: 400 },
        );
      }
    }

    const chargeAmount = Math.round((serverTotalBeforeCredit - creditApplied) * 100) / 100;

    // Fix 3: Reject large price mismatches (> $1.00) instead of just logging
    if (totalPrice != null && Math.abs(totalPrice - chargeAmount) > 1.00) {
      logger.warn(`Price mismatch rejected: client=${totalPrice}, server=${chargeAmount}, booking for vehicle ${vehicleId}`);
      logBookingEvent("checkout_price_mismatch", {
        vehicleId,
        client: totalPrice,
        server: chargeAmount,
      });
      return NextResponse.json(
        { success: false, message: "Price mismatch detected. Please try again." },
        { status: 400 }
      );
    }

    // Allow small rounding tolerance ($0.02) between client and server for logging only
    if (totalPrice != null && Math.abs(totalPrice - chargeAmount) > 0.02 && Math.abs(totalPrice - chargeAmount) <= 1.00) {
      logger.warn(`Minor price variance: client=${totalPrice}, server=${chargeAmount}, booking for vehicle ${vehicleId}`);
    }

    if (!Number.isFinite(chargeAmount) || chargeAmount < 0) {
      return NextResponse.json(
        { success: false, message: "Invalid charge amount calculated" },
        { status: 500 }
      );
    }

    // Stripe requires minimum charge of $0.50 when amount is positive
    if (chargeAmount > 0 && chargeAmount < 0.50) {
      return NextResponse.json(
        { success: false, message: "Minimum booking amount is $0.50" },
        { status: 400 }
      );
    }

    if (matchedExisting && !authForCustomer) {
      logBookingEvent("checkout_matched_existing_customer", {
        customerId,
        email: bookingCustomerEmail,
      });
    }

    // Re-check vehicle availability immediately before insert to prevent race condition
    const finalOverlap = await checkBookingOverlap(supabase, vehicleId, pickupDate, returnDate, pickupTime ?? null, returnTime ?? null);
    if (finalOverlap) {
      logBookingEvent("checkout_overlap", { vehicleId, phase: "pre_insert" });
      return finalOverlap;
    }

    // 2. Create booking in Supabase (status: pending_approval)
    // Public checkout bookings require admin approval before payment is collected.
    const bookingId = "bk" + crypto.randomUUID().replace(/-/g, "").slice(0, 7);
    const { error: bookingError } = await supabase.from("bookings").insert({
      id: bookingId,
      customer_id: customerId,
      vehicle_id: vehicleId,
      customer_name: bookingCustomerName,
      customer_email: bookingCustomerEmail,
      customer_phone: bookingCustomerPhone,
      pickup_date: pickupDate,
      return_date: returnDate,
      pickup_time: pickupTime || null,
      return_time: returnTime || null,
      extras: extras || [],
      total_price: serverTotalBeforeCredit,
      promo_code: appliedPromoCode,
      discount_amount: appliedDiscountAmount,
      credit_applied: creditApplied,
      deposit: 0,
      status: "pending_approval",
      signed_name: signedName || null,
      insurance_proof_url: insuranceProofUrl || null,
      insurance_opted_out: insuranceOptedOut || false,
      id_document_url: effectiveIdDocumentUrl,
      id_document_back_url: effectiveIdBackUrl,
      pickup_location_id: pickupLocationId || null,
      return_location_id: returnLocationId || null,
      location_surcharge: validatedSurcharge || 0,
      origin_channel: "public_checkout",
      created_by_role: "customer",
      created_by_user_id: customerId,
    });

    if (bookingError) {
      logger.error("Supabase booking error:", bookingError);
      return NextResponse.json(
        { success: false, message: "Failed to create booking" },
        { status: 500 }
      );
    }

    if (isOwnAccount && customerId) {
      try {
        await saveIdPhotosToProfile(supabase, customerId, { front: newFrontUrl, back: newBackUrl });
      } catch (err) {
        logger.error("Failed to save ID photos to profile:", err);
      }
    }

    queueGoogleCalendarBookingSync(bookingId);

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://rentnextgearauto.com";

    // 3. Send emails for pending approval booking
    const emailData = {
      bookingId,
      customerName: bookingCustomerName || "Customer",
      customerEmail: bookingCustomerEmail,
      vehicleName: vehicleName || "Vehicle",
      pickupDate,
      returnDate,
      pickupTime: pickupTime || undefined,
      returnTime: returnTime || undefined,
      totalPrice: serverTotalBeforeCredit,
      deposit: chargeAmount,
      pickupLocationName: pickupLocationName || undefined,
      returnLocationName: returnLocationName || undefined,
    };

    // Send "under review" email to customer
    sendBookingPendingApprovalEmail(emailData).catch((error) => {
      logger.error("Failed to send pending approval email to customer:", error);
    });

    // Send "approval needed" notification to admin
    sendAdminBookingApprovalNeeded(emailData).catch((error) => {
      logger.error("Failed to send admin approval notification:", error);
    });

    // 4. Return success - customer will receive payment link after admin approval
    return NextResponse.json({
      success: true,
      data: {
        sessionId: null,
        sessionUrl: `${siteUrl}/booking/submitted?booking_id=${bookingId}`,
        bookingId,
        pendingApproval: true,
      },
    });
  } catch (error) {
    logger.error("Checkout error:", error);
    return NextResponse.json(
      { success: false, message: "Checkout failed" },
      { status: 500 }
    );
  }
}
