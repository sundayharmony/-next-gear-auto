import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { reviewLimiter, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { readStoredReviewText } from "@/lib/reviews/review-text";

// GET: Return reviews — verified staff see all statuses, public only sees approved
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const vehicleId = searchParams.get("vehicleId");
  const adminRequested = searchParams.get("admin") === "true";
  const statusFilter = searchParams.get("status"); // all, pending, approved, rejected
  const supabase = getServiceSupabase();

  // Verify staff identity if admin-style review view requested
  let isStaff = false;
  if (adminRequested) {
    const auth = await verifyAdminOrManager(req);
    isStaff = auth.authorized;
  }

  // Try to fetch from Supabase first
  try {
    let query = supabase
      .from("reviews")
      .select("*")
      .order("created_at", { ascending: false });

    // For public API, only show approved. For verified admin, optionally filter by status
    if (!isStaff) {
      query = query.eq("status", "approved");
    } else if (statusFilter && statusFilter !== "all") {
      query = query.eq("status", statusFilter);
    }

    if (vehicleId) {
      query = query.eq("vehicle_id", vehicleId);
    }

    const { data: dbReviews, error } = await query;

    if (error) {
      logger.error("Reviews fetch error:", error);
      return NextResponse.json({ data: [], success: false, message: "Failed to fetch reviews" }, { status: 500 });
    }

    // Map Supabase reviews to frontend format
    const reviews = (dbReviews || []).map((r) => ({
      id: r.id,
      customerId: r.customer_id,
      customerName: readStoredReviewText(r.customer_name),
      vehicleId: r.vehicle_id,
      rating: r.rating,
      text: readStoredReviewText(r.text),
      status: r.status,
      createdAt: r.created_at,
      isVerified: true,
    }));

    return NextResponse.json({ data: reviews, success: true }, {
      headers: {
        "Cache-Control": isStaff ? "no-store, no-cache" : "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (err) {
    logger.error("Reviews GET error:", err);
    return NextResponse.json({ data: [], success: false, message: "Failed to fetch reviews" }, { status: 500 });
  }
}

// POST: Submit a new review
export async function POST(req: NextRequest) {
  // Rate limiting
  const ip = getClientIp(req);
  const rateCheck = await reviewLimiter.check(ip);
  if (!rateCheck.allowed) {
    return rateLimitResponse(rateCheck.resetAt);
  }

  const supabase = getServiceSupabase();
  try {
    let body;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, message: "Invalid JSON body" }, { status: 400 });
    }

    const { customerId, customerName, vehicleId, bookingId, rating, text } = body;

    // Validation
    if (typeof customerName !== "string" || typeof vehicleId !== "string" || !customerName.trim() || !vehicleId.trim() || !rating || !text) {
      return NextResponse.json(
        { success: false, message: "customerName, vehicleId, rating, and text are required" },
        { status: 400 }
      );
    }

    if (typeof rating !== "number" || !Number.isFinite(rating) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { success: false, message: "Rating must be an integer between 1 and 5" },
        { status: 400 }
      );
    }

    if (typeof text !== "string" || text.trim().length === 0 || text.length > 500) {
      return NextResponse.json(
        { success: false, message: "Review text must be between 1 and 500 characters" },
        { status: 400 }
      );
    }

    if (customerName.trim().length > 100 || vehicleId.length > 100) {
      return NextResponse.json({ success: false, message: "Name must be 100 characters or less" }, { status: 400 });
    }

    // Saved as typed: React escapes on render and CSV exports guard formulas, so escaping here
    // only made "&" show up as "&amp;" on the site.
    const safeName = customerName.trim();
    const safeText = text.trim();

    // Insert into Supabase
    const reviewId = `rev_${crypto.randomUUID()}`;

    const { data, error } = await supabase.from("reviews").insert({
      id: reviewId,
      customer_id: typeof customerId === "string" && customerId ? customerId : null,
      customer_name: safeName,
      vehicle_id: vehicleId.trim(),
      booking_id: typeof bookingId === "string" && bookingId ? bookingId : null,
      rating,
      text: safeText,
      status: "pending", // Reviews need admin approval
    }).select().maybeSingle();

    if (error) {
      logger.error("Review insert error:", error);
      return NextResponse.json(
        { success: false, message: "Failed to submit review. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        id: data.id,
        message: "Thank you! Your review has been submitted and will appear after approval.",
      },
    });
  } catch (err) {
    logger.error("Review POST error:", err);
    return NextResponse.json(
      { success: false, message: "Failed to submit review" },
      { status: 500 }
    );
  }
}

// PATCH: Approve or reject a review (staff)
export async function PATCH(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  try {
    let body;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, message: "Invalid JSON body" }, { status: 400 });
    }

    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json({ success: false, message: "id and status are required" }, { status: 400 });
    }

    if (!["approved", "rejected", "pending"].includes(status)) {
      return NextResponse.json({ success: false, message: "Invalid status" }, { status: 400 });
    }

    const { error } = await supabase
      .from("reviews")
      .update({ status })
      .eq("id", id);

    if (error) {
      logger.error("Review PATCH error:", error);
      return NextResponse.json({ success: false, message: "Failed to update review" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    logger.error("Review PATCH error:", err);
    return NextResponse.json({ success: false, message: "Failed to update review" }, { status: 500 });
  }
}

// DELETE: Remove a review (staff)
export async function DELETE(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ success: false, message: "id is required" }, { status: 400 });
  }

  try {
    const { error } = await supabase.from("reviews").delete().eq("id", id);

    if (error) {
      logger.error("Review DELETE error:", error);
      return NextResponse.json({ success: false, message: "Failed to delete review" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    logger.error("Review DELETE error:", err);
    return NextResponse.json({ success: false, message: "Failed to delete review" }, { status: 500 });
  }
}
