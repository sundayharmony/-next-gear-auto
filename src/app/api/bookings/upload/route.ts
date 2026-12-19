import { customerIdForBooking, saveIdPhotosToProfile } from "@/lib/customers/id-on-file";
import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { getAuthFromRequest } from "@/lib/auth/jwt";
import { validateImageOrPdfMagicBytes } from "@/lib/security/magic-bytes";
import { tokenHasOwnerAccess } from "@/lib/auth/roles";
import { getOwnerVehicleIds } from "@/lib/owner/owner-check";
import { logger } from "@/lib/utils/logger";
import {
  BOOKING_UPLOAD_ALLOWED_MIME_TYPES,
  BOOKING_UPLOAD_DOC_TYPES,
  BOOKING_UPLOAD_MAX_BYTES,
  documentUrlColumn,
} from "@/lib/bookings/upload-limits";

export async function POST(request: NextRequest) {
  try {
    // Require authentication — only the booking owner or an admin can upload documents
    let auth;
    try {
      auth = await getAuthFromRequest(request);
    } catch {
      auth = null;
    }
    if (!auth) {
      return NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      );
    }

    const supabase = getServiceSupabase();
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const bookingId = formData.get("bookingId") as string | null;
    const docType = formData.get("type") as string | null; // "id_document", "id_document_back" or "insurance_proof"

    if (!file || !bookingId || !docType) {
      return NextResponse.json(
        { success: false, error: `Missing required fields: file=${!!file}, bookingId=${bookingId}, type=${docType}` },
        { status: 400 }
      );
    }

    // Validate docType
    if (!(BOOKING_UPLOAD_DOC_TYPES as readonly string[]).includes(docType)) {
      return NextResponse.json(
        { success: false, error: "Invalid document type" },
        { status: 400 }
      );
    }

    // Verify the caller may upload for this booking (staff, renter, or vehicle owner).
    if (auth.role !== "admin" && auth.role !== "manager") {
      const { data: bookingRow } = await supabase
        .from("bookings")
        .select("customer_email, vehicle_id")
        .eq("id", bookingId)
        .maybeSingle();

      if (!bookingRow) {
        return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
      }

      const isRenter =
        bookingRow.customer_email?.toLowerCase() === auth.email?.toLowerCase();
      let isVehicleOwner = false;
      if (tokenHasOwnerAccess(auth) && bookingRow.vehicle_id) {
        const owned = await getOwnerVehicleIds(auth.sub);
        isVehicleOwner = owned.includes(bookingRow.vehicle_id as string);
      }

      if (!isRenter && !isVehicleOwner) {
        return NextResponse.json(
          { success: false, error: "You can only upload documents for your own bookings" },
          { status: 403 }
        );
      }
    }

    // Validate file type
    if (!(BOOKING_UPLOAD_ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid file type "${file.type}". Use JPG, PNG, WebP, or PDF.`,
        },
        { status: 400 }
      );
    }

    // Validate file extension matches MIME type
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const extMimeMap: Record<string, string[]> = {
      jpg: ["image/jpeg"], jpeg: ["image/jpeg"], png: ["image/png"],
      webp: ["image/webp"], pdf: ["application/pdf"],
    };
    if (!extMimeMap[ext] || !extMimeMap[ext].includes(file.type)) {
      return NextResponse.json({ success: false, error: "File extension does not match content type" }, { status: 400 });
    }

    // Validate file size (5MB max)
    if (file.size > BOOKING_UPLOAD_MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: "File too large. Maximum 5MB." },
        { status: 400 }
      );
    }

    const fileExt = ext || "jpg";
    const fileName = `${bookingId}/${docType}_${crypto.randomUUID()}.${fileExt}`;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // The declared type comes from the browser; check the file really is that type.
    if (!validateImageOrPdfMagicBytes(buffer, file.type)) {
      return NextResponse.json(
        { success: false, error: "File content does not match its type. Use a JPG, PNG, WebP or PDF file." },
        { status: 400 }
      );
    }

    // Use upsert: true to allow re-uploads
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from("booking-documents")
      .upload(fileName, buffer, { contentType: file.type, upsert: true });

    if (uploadError) {
      logger.error("Storage upload error:", JSON.stringify(uploadError));
      // If bucket doesn't exist, try creating it
      if (uploadError.message?.includes("not found") || uploadError.message?.includes("Bucket") || (uploadError as any)?.statusCode === 404) {
        try {
          await supabase.storage.createBucket("booking-documents", {
            public: false,
            fileSizeLimit: 10485760,
          });
        } catch (createError) {
          // Bucket may already exist from concurrent request — ignore and proceed with retry
          logger.warn("Bucket creation failed (may already exist):", createError);
        }
        // Retry upload
        const { data: retryData, error: retryError } = await supabase.storage
          .from("booking-documents")
          .upload(fileName, buffer, { contentType: file.type, upsert: true });
        if (retryError) {
          logger.error("Retry upload error:", JSON.stringify(retryError));
          return NextResponse.json(
            { success: false, error: `Upload failed after retry: ${retryError.message}` },
            { status: 500 }
          );
        }
        if (retryData) {
          const { data: retryUrl } = supabase.storage
            .from("booking-documents")
            .getPublicUrl(retryData.path);
          return updateBookingAndRespond(supabase, bookingId, docType, retryUrl.publicUrl);
        }
      }
      return NextResponse.json(
        { success: false, error: `Upload failed: ${uploadError.message}` },
        { status: 500 }
      );
    }

    const { data: urlData } = supabase.storage
      .from("booking-documents")
      .getPublicUrl(uploadData.path);

    return updateBookingAndRespond(supabase, bookingId, docType, urlData.publicUrl);
  } catch (error) {
    logger.error("Booking upload error:", error);
    return NextResponse.json(
      { success: false, error: `Internal server error: ${error instanceof Error ? error.message : "Unknown"}` },
      { status: 500 }
    );
  }
}

async function updateBookingAndRespond(supabase: ReturnType<typeof import("@/lib/db/supabase").getServiceSupabase>, bookingId: string, docType: string, publicUrl: string) {
  const columnName = documentUrlColumn(docType);
  const updateData: Record<string, unknown> = { [columnName]: publicUrl };
  if (docType === "insurance_proof") {
    updateData.insurance_opted_out = false;
  }

  const { error: updateError } = await supabase
    .from("bookings")
    .update(updateData)
    .eq("id", bookingId);

  if (updateError) {
    logger.error("Database update error:", JSON.stringify(updateError));
    return NextResponse.json(
      { success: false, url: publicUrl, message: `File uploaded but failed to link to booking: ${updateError.message}` },
      { status: 500 }
    );
  }

  // ID photos belong to the customer: store them on the profile so no other booking asks again.
  if (docType === "id_document" || docType === "id_document_back") {
    try {
      const { data: row } = await supabase
        .from("bookings")
        .select("customer_id, customer_email")
        .eq("id", bookingId)
        .maybeSingle();
      const customerId = await customerIdForBooking(supabase, row);
      if (customerId) {
        await saveIdPhotosToProfile(
          supabase,
          customerId,
          docType === "id_document" ? { front: publicUrl } : { back: publicUrl },
        );
      }
    } catch (err) {
      logger.warn("ID photo saved to booking but not to the customer profile:", err);
    }
  }

  return NextResponse.json({ success: true, url: publicUrl });
}
