import { regenerateSignedAgreementForBooking } from "@/lib/agreement/signed-agreement";
import { logger } from "@/lib/utils/logger";

/** Signed agreements print the renter's license details, so rebuild them after those details change. */
export async function refreshSignedAgreements(
  supabase: any,
  customerId: string,
): Promise<{ agreementsUpdated: number; agreementsFailed: number }> {
  let agreementsUpdated = 0;
  let agreementsFailed = 0;
  try {
    const { data: signed } = await supabase
      .from("bookings")
      .select("*")
      .eq("customer_id", customerId)
      .not("rental_agreement_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(25);
    for (const booking of signed || []) {
      try {
        if (await regenerateSignedAgreementForBooking(supabase, booking)) agreementsUpdated++;
      } catch (err) {
        agreementsFailed++;
        logger.error("Agreement refresh after license save failed:", err);
      }
    }
  } catch (err) {
    logger.error("Agreement lookup after license save failed:", err);
  }
  return { agreementsUpdated, agreementsFailed };
}
