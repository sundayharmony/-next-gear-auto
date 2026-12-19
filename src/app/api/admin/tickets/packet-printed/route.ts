import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";

/**
 * PUT /api/admin/tickets/packet-printed  { id, printed: boolean }
 * Staff only. Marks (or unmarks) a ticket's court packet as printed.
 */
export async function PUT(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id || typeof body?.printed !== "boolean") {
    return NextResponse.json({ success: false, message: "Ticket id and printed flag required" }, { status: 400 });
  }
  const printedAt = body.printed ? new Date().toISOString() : null;

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("tickets")
    .update({ packet_printed_at: printedAt })
    .eq("id", id)
    .select("id, packet_printed_at")
    .maybeSingle();

  if (error) {
    logger.error("Ticket packet-printed update error:", error);
    const missingColumn = /packet_printed_at/i.test(error.message);
    return NextResponse.json(
      { success: false, message: missingColumn ? "Printed tracking isn't set up in the database yet (run supabase-ticket-packet-printed.sql)." : "Could not save" },
      { status: 500 },
    );
  }
  if (!data) return NextResponse.json({ success: false, message: "Ticket not found" }, { status: 404 });
  return NextResponse.json({ success: true, packetPrintedAt: data.packet_printed_at ?? null });
}
