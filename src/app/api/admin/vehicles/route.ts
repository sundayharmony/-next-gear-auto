import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin, verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { isMissingColumnError } from "@/lib/utils/supabase-column-errors";
import { latestRegistrationExpiry } from "@/lib/vehicles/registration-status";
import {
  migrateTempImagesForVehicle,
  validateVehicleImagesInput,
} from "@/lib/admin/vehicle-images";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

function isValidVehicleId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const trimmed = id.trim();
  if (!trimmed) return false;
  // Support both legacy IDs (e.g. "v1", "v177...") and UUID IDs.
  return /^[A-Za-z0-9_-]{1,80}$/.test(trimmed);
}

// GET: List all vehicles from Supabase
export async function GET(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  try {
    const isManager = auth.role === "manager";
    const managerSelect =
      "id, year, make, model, category, daily_rate, images, is_available, features, specs, mileage, maintenance_status, description, color, is_published, created_at";
    const adminSelect =
      "id, year, make, model, category, daily_rate, images, is_available, features, specs, mileage, license_plate, vin, insurance_card_urls, maintenance_status, description, color, purchase_price, is_financed, monthly_payment, monthly_insurance, payment_day_of_month, financing_start_date, is_published, created_at";
    const adminSelectBase =
      "id, year, make, model, category, daily_rate, images, is_available, features, specs, mileage, license_plate, vin, insurance_card_urls, maintenance_status, description, color, purchase_price, is_financed, monthly_payment, payment_day_of_month, financing_start_date, is_published, created_at";
    let vehiclesQuery = isManager
      ? supabase.from("vehicles").select(managerSelect)
      : supabase.from("vehicles").select(adminSelect);
    let { data, error } = await vehiclesQuery.order("created_at", { ascending: true });
    if (!isManager && error && isMissingColumnError(error)) {
      vehiclesQuery = supabase.from("vehicles").select(adminSelectBase);
      ({ data, error } = await vehiclesQuery.order("created_at", { ascending: true }));
    }

    if (error) {
      logger.error("Admin vehicles GET Supabase error:", error);
      return NextResponse.json({ success: false, message: "Failed to load vehicles" }, { status: 500 });
    }

    // Registration summary (admin only). Best effort: older databases lack expires_on.
    const registrations = new Map<string, { count: number; dates: { expiresOn: string | null }[] }>();
    if (!isManager) {
      let reg = await supabase
        .from("ticket_evidence_documents")
        .select("vehicle_id, expires_on")
        .eq("kind", "registration")
        .not("vehicle_id", "is", null);
      if (reg.error && isMissingColumnError(reg.error)) {
        reg = (await supabase
          .from("ticket_evidence_documents")
          .select("vehicle_id")
          .eq("kind", "registration")
          .not("vehicle_id", "is", null)) as unknown as typeof reg;
      }
      for (const r of (reg.data || []) as Array<{ vehicle_id: string; expires_on?: string | null }>) {
        const entry = registrations.get(r.vehicle_id) || { count: 0, dates: [] };
        entry.count += 1;
        entry.dates.push({ expiresOn: r.expires_on ?? null });
        registrations.set(r.vehicle_id, entry);
      }
    }

    const vehicles = (data || []).map((row) => {
      const v = row as Record<string, unknown>;
      const reg = registrations.get(String(v.id));
      return {
      id: v.id,
      year: v.year || 2024,
      make: v.make || "",
      model: v.model || "",
      category: v.category,
      images: v.images || [],
      specs: v.specs || {},
      dailyRate: v.daily_rate ?? 0,
      features: v.features || [],
      isAvailable: v.is_available,
      description: v.description || "",
      color: v.color || "",
      mileage: v.mileage ?? 0,
      licensePlate: isManager ? undefined : String(v.license_plate || ""),
      vin: isManager ? undefined : String(v.vin || ""),
      insuranceCardUrls: isManager ? undefined : ((v.insurance_card_urls as string[]) || []),
      maintenanceStatus: v.maintenance_status || "good",
      purchasePrice: isManager ? undefined : (Number(v.purchase_price) || 0),
      isFinanced: isManager ? undefined : Boolean(v.is_financed),
      monthlyPayment: isManager ? undefined : (Number(v.monthly_payment) || 0),
      monthlyInsurance: isManager ? undefined : (Number(v.monthly_insurance) || 0),
      paymentDayOfMonth: isManager ? undefined : (Number(v.payment_day_of_month) || 1),
      financingStartDate: isManager ? undefined : (String(v.financing_start_date || "") || null),
      isPublished: v.is_published !== false,
      registrationDocCount: isManager ? undefined : (reg?.count ?? 0),
      registrationExpiresOn: isManager ? undefined : (reg ? latestRegistrationExpiry(reg.dates) : null),
      createdAt: v.created_at || null,
    };
    });
    return NextResponse.json({ success: true, data: vehicles }, {
      headers: {
        "Cache-Control": "no-store, no-cache",
      },
    });
  } catch (error) {
    logger.error("Admin vehicles GET error:", error);
    return NextResponse.json({ success: false, message: "Failed to load vehicles" }, { status: 500 });
  }
}

// POST: Add a new vehicle (admin or manager)
export async function POST(request: NextRequest) {
  const auth = await verifyAdminOrManager(request);
  if (!auth.authorized) return auth.response;
  const isManager = auth.role === "manager";
  const supabase = getServiceSupabase();
  try {
    const body = await readJsonObject(request);
    if (!body) return invalidJsonResponse();

    // Server-side validation
    if (!body.make?.trim() || !body.model?.trim()) {
      return NextResponse.json({ success: false, message: "Make and Model are required" }, { status: 400 });
    }
    if (body.dailyRate !== undefined && (typeof body.dailyRate !== "number" || body.dailyRate <= 0 || !Number.isFinite(body.dailyRate))) {
      return NextResponse.json({ success: false, message: "Daily rate must be a positive number" }, { status: 400 });
    }
    if (body.year !== undefined && (typeof body.year !== "number" || body.year <= 0 || body.year < 1900 || body.year > new Date().getFullYear() + 1)) {
      return NextResponse.json({ success: false, message: "Year must be a positive number between 1900 and next year" }, { status: 400 });
    }
    if (!isManager) {
      if (body.purchasePrice !== undefined && (typeof body.purchasePrice !== "number" || body.purchasePrice < 0 || !Number.isFinite(body.purchasePrice))) {
        return NextResponse.json({ success: false, message: "Purchase price must be a non-negative number" }, { status: 400 });
      }
      if (body.monthlyPayment !== undefined && (typeof body.monthlyPayment !== "number" || body.monthlyPayment < 0 || !Number.isFinite(body.monthlyPayment))) {
        return NextResponse.json({ success: false, message: "Monthly payment must be a non-negative number" }, { status: 400 });
      }
      if (body.monthlyInsurance !== undefined && (typeof body.monthlyInsurance !== "number" || body.monthlyInsurance < 0 || !Number.isFinite(body.monthlyInsurance))) {
        return NextResponse.json({ success: false, message: "Monthly insurance must be a non-negative number" }, { status: 400 });
      }
      if (body.paymentDayOfMonth !== undefined && (typeof body.paymentDayOfMonth !== "number" || body.paymentDayOfMonth < 1 || body.paymentDayOfMonth > 31)) {
        return NextResponse.json({ success: false, message: "Payment day must be between 1 and 31" }, { status: 400 });
      }
    }
    if (body.mileage !== undefined && (typeof body.mileage !== "number" || body.mileage < 0 || !Number.isFinite(body.mileage))) {
      return NextResponse.json({ success: false, message: "Mileage must be a non-negative number" }, { status: 400 });
    }

    const id = crypto.randomUUID();

    let images: string[] = [];
    if (body.images !== undefined) {
      const imageValidation = validateVehicleImagesInput(body.images);
      if (!imageValidation.ok) {
        return NextResponse.json(
          { success: false, message: imageValidation.message },
          { status: 400 }
        );
      }
      images = await migrateTempImagesForVehicle(
        supabase,
        id,
        imageValidation.images
      );
    }

    const { data, error } = await supabase
      .from("vehicles")
      .insert({
        id,
        year: body.year || 2024,
        make: body.make || "",
        model: body.model || "",
        category: body.category,
        images,
        specs: body.specs || { passengers: 5, luggage: 2, transmission: "Automatic", fuelType: "Gasoline", mpg: 30, doors: 4 },
        daily_rate: body.dailyRate,
        features: body.features || [],
        is_available: body.isAvailable !== false,
        is_published: body.isPublished !== false,
        description: body.description || "",
        color: body.color || "",
        mileage: body.mileage ?? 0,
        license_plate: isManager ? "" : (body.licensePlate || ""),
        vin: isManager ? "" : (body.vin || ""),
        insurance_card_urls: isManager ? [] : (body.insuranceCardUrls || []),
        maintenance_status: body.maintenanceStatus || "good",
        purchase_price: isManager ? 0 : (body.purchasePrice ?? 0),
        is_financed: isManager ? false : (body.isFinanced ?? false),
        monthly_payment: isManager ? 0 : (body.monthlyPayment ?? 0),
        monthly_insurance: isManager ? 0 : (body.monthlyInsurance ?? 0),
        payment_day_of_month: isManager ? 1 : (body.paymentDayOfMonth ?? 1),
        financing_start_date: isManager ? null : (body.financingStartDate || null),
      })
      .select()
      .maybeSingle();

    if (error) {
      if (isMissingColumnError(error) && "monthly_insurance" in (error as object)) {
        // Column not migrated yet — retry without it.
      }
      logger.error("Vehicle create error:", error);
      if (isMissingColumnError(error)) {
        const retry = await supabase
          .from("vehicles")
          .insert({
            id,
            year: body.year || 2024,
            make: body.make || "",
            model: body.model || "",
            category: body.category,
            images,
            specs: body.specs || { passengers: 5, luggage: 2, transmission: "Automatic", fuelType: "Gasoline", mpg: 30, doors: 4 },
            daily_rate: body.dailyRate,
            features: body.features || [],
            is_available: body.isAvailable !== false,
            is_published: body.isPublished !== false,
            description: body.description || "",
            color: body.color || "",
            mileage: body.mileage ?? 0,
            license_plate: isManager ? "" : (body.licensePlate || ""),
            vin: isManager ? "" : (body.vin || ""),
            insurance_card_urls: isManager ? [] : (body.insuranceCardUrls || []),
            maintenance_status: body.maintenanceStatus || "good",
            purchase_price: isManager ? 0 : (body.purchasePrice ?? 0),
            is_financed: isManager ? false : (body.isFinanced ?? false),
            monthly_payment: isManager ? 0 : (body.monthlyPayment ?? 0),
            payment_day_of_month: isManager ? 1 : (body.paymentDayOfMonth ?? 1),
            financing_start_date: isManager ? null : (body.financingStartDate || null),
          })
          .select()
          .maybeSingle();
        if (!retry.error) {
          return NextResponse.json({ success: true, data: retry.data }, { status: 201 });
        }
      }
      return NextResponse.json({ success: false, message: "Failed to create vehicle" }, { status: 500 });
    }

    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch {
    return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 });
  }
}

// PUT: Update a vehicle
export async function PUT(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  try {
    const body = await readJsonObject(request);
    if (!body) return invalidJsonResponse();
    const { id, ...updates } = body;

    if (!id) {
      return NextResponse.json({ success: false, message: "Vehicle ID required" }, { status: 400 });
    }

    if (!isValidVehicleId(id)) {
      return NextResponse.json({ success: false, message: "Invalid vehicle ID" }, { status: 400 });
    }

    // Server-side validation for updates
    if (updates.make !== undefined && !updates.make?.trim()) {
      return NextResponse.json({ success: false, message: "Make cannot be empty" }, { status: 400 });
    }
    if (updates.model !== undefined && !updates.model?.trim()) {
      return NextResponse.json({ success: false, message: "Model cannot be empty" }, { status: 400 });
    }
    if (updates.dailyRate !== undefined && (typeof updates.dailyRate !== "number" || updates.dailyRate <= 0 || !Number.isFinite(updates.dailyRate))) {
      return NextResponse.json({ success: false, message: "Daily rate must be a positive number" }, { status: 400 });
    }
    if (updates.year !== undefined && (typeof updates.year !== "number" || updates.year <= 0 || updates.year < 1900 || updates.year > new Date().getFullYear() + 1)) {
      return NextResponse.json({ success: false, message: "Year must be a positive number between 1900 and next year" }, { status: 400 });
    }
    if (updates.purchasePrice !== undefined && (typeof updates.purchasePrice !== "number" || updates.purchasePrice < 0 || !Number.isFinite(updates.purchasePrice))) {
      return NextResponse.json({ success: false, message: "Purchase price must be a non-negative number" }, { status: 400 });
    }
    if (updates.mileage !== undefined && (typeof updates.mileage !== "number" || updates.mileage < 0 || !Number.isFinite(updates.mileage))) {
      return NextResponse.json({ success: false, message: "Mileage must be a non-negative number" }, { status: 400 });
    }
    if (updates.monthlyPayment !== undefined && (typeof updates.monthlyPayment !== "number" || updates.monthlyPayment < 0 || !Number.isFinite(updates.monthlyPayment))) {
      return NextResponse.json({ success: false, message: "Monthly payment must be a non-negative number" }, { status: 400 });
    }
    if (updates.monthlyInsurance !== undefined && (typeof updates.monthlyInsurance !== "number" || updates.monthlyInsurance < 0 || !Number.isFinite(updates.monthlyInsurance))) {
      return NextResponse.json({ success: false, message: "Monthly insurance must be a non-negative number" }, { status: 400 });
    }
    if (updates.paymentDayOfMonth !== undefined && (typeof updates.paymentDayOfMonth !== "number" || updates.paymentDayOfMonth < 1 || updates.paymentDayOfMonth > 31)) {
      return NextResponse.json({ success: false, message: "Payment day must be between 1 and 31" }, { status: 400 });
    }

    const dbUpdates: Record<string, unknown> = {};
    if (updates.year !== undefined) dbUpdates.year = updates.year;
    if (updates.make !== undefined) dbUpdates.make = updates.make;
    if (updates.model !== undefined) dbUpdates.model = updates.model;
    if (updates.category !== undefined) dbUpdates.category = updates.category;
    if (updates.dailyRate !== undefined) dbUpdates.daily_rate = updates.dailyRate;
    if (updates.isAvailable !== undefined) dbUpdates.is_available = updates.isAvailable;
    if (updates.isPublished !== undefined) dbUpdates.is_published = updates.isPublished;
    if (updates.description !== undefined) dbUpdates.description = updates.description;
    if (updates.features !== undefined) dbUpdates.features = updates.features;
    if (updates.specs !== undefined) dbUpdates.specs = updates.specs;
    if (updates.images !== undefined) {
      const imageValidation = validateVehicleImagesInput(updates.images);
      if (!imageValidation.ok) {
        return NextResponse.json(
          { success: false, message: imageValidation.message },
          { status: 400 }
        );
      }
      dbUpdates.images = imageValidation.images;
    }
    if (updates.color !== undefined) dbUpdates.color = updates.color;
    if (updates.mileage !== undefined) dbUpdates.mileage = updates.mileage;
    if (updates.licensePlate !== undefined) dbUpdates.license_plate = updates.licensePlate;
    if (updates.vin !== undefined) dbUpdates.vin = updates.vin;
    if (updates.insuranceCardUrls !== undefined) dbUpdates.insurance_card_urls = updates.insuranceCardUrls;
    if (updates.maintenanceStatus !== undefined) dbUpdates.maintenance_status = updates.maintenanceStatus;
    if (updates.purchasePrice !== undefined) dbUpdates.purchase_price = updates.purchasePrice;
    if (updates.isFinanced !== undefined) dbUpdates.is_financed = updates.isFinanced;
    if (updates.monthlyPayment !== undefined) dbUpdates.monthly_payment = updates.monthlyPayment;
    if (updates.monthlyInsurance !== undefined) dbUpdates.monthly_insurance = updates.monthlyInsurance;
    if (updates.paymentDayOfMonth !== undefined) dbUpdates.payment_day_of_month = updates.paymentDayOfMonth;
    if (updates.financingStartDate !== undefined) dbUpdates.financing_start_date = updates.financingStartDate;

    let { error } = await supabase
      .from("vehicles")
      .update(dbUpdates)
      .eq("id", id);

    if (error && isMissingColumnError(error) && "monthly_insurance" in dbUpdates) {
      const { monthly_insurance: _mi, ...withoutInsurance } = dbUpdates;
      ({ error } = await supabase.from("vehicles").update(withoutInsurance).eq("id", id));
    }

    if (error) {
      logger.error("Vehicle update error:", error);
      return NextResponse.json({ success: false, message: "Failed to update vehicle" }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: "Vehicle updated" });
  } catch {
    return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 });
  }
}

// DELETE: Remove a vehicle
export async function DELETE(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Vehicle ID required" }, { status: 400 });
    }

    if (!isValidVehicleId(id)) {
      return NextResponse.json({ success: false, message: "Invalid vehicle ID" }, { status: 400 });
    }

    // Fetch vehicle first to get image URLs for storage cleanup
    const { data: vehicle } = await supabase
      .from("vehicles")
      .select("images")
      .eq("id", id)
      .maybeSingle();

    const { deleteVehicleWithDependencies } = await import("@/lib/vehicles/delete-vehicle");
    let cleanup: { bookings: number; blockedDates: number; maintenanceRecords: number };
    try {
      cleanup = await deleteVehicleWithDependencies(supabase, id);
    } catch (cleanupErr) {
      const message =
        cleanupErr instanceof Error ? cleanupErr.message : "Failed to delete vehicle dependencies";
      logger.error("Vehicle dependency cleanup failed:", { vehicleId: id, cleanupErr });
      return NextResponse.json({ success: false, message }, { status: 500 });
    }

    // Clean up images from Supabase storage after successful delete
    if (vehicle?.images && vehicle.images.length > 0) {
      try {
        const bucket = "vehicle-images";
        const filePaths = (vehicle.images as string[])
          .map((url: string) => {
            const marker = `/storage/v1/object/public/${bucket}/`;
            const idx = url.indexOf(marker);
            return idx !== -1 ? url.substring(idx + marker.length) : null;
          })
          .filter(Boolean) as string[];
        if (filePaths.length > 0) {
          await supabase.storage.from(bucket).remove(filePaths);
        }
      } catch (cleanupErr) {
        logger.error("Failed to clean up vehicle images from storage:", cleanupErr);
      }
    }

    const removed: string[] = [];
    if (cleanup.bookings > 0) {
      removed.push(`${cleanup.bookings} booking${cleanup.bookings === 1 ? "" : "s"}`);
    }
    if (cleanup.blockedDates > 0) {
      removed.push(`${cleanup.blockedDates} blocked date${cleanup.blockedDates === 1 ? "" : "s"}`);
    }
    if (cleanup.maintenanceRecords > 0) {
      removed.push(
        `${cleanup.maintenanceRecords} maintenance record${cleanup.maintenanceRecords === 1 ? "" : "s"}`
      );
    }

    const message =
      removed.length > 0
        ? `Vehicle deleted (${removed.join(", ")} removed)`
        : "Vehicle deleted";

    return NextResponse.json({ success: true, message, data: cleanup });
  } catch {
    return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 });
  }
}
