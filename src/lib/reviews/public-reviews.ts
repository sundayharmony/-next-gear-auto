import { getServiceSupabase } from "@/lib/db/supabase";
import { logger } from "@/lib/utils/logger";
import { readStoredReviewText } from "./review-text";

export interface PublicReview {
  id: string;
  customerName: string;
  rating: number;
  text: string;
}

/** Server-side home-page reviews. Mirrors public GET /api/reviews (approved only); empty hides the section. */
export async function fetchPublicReviews(limit = 3): Promise<PublicReview[]> {
  const supabase = getServiceSupabase();

  try {
    const { data, error } = await supabase
      .from("reviews")
      .select("id, customer_name, rating, text")
      .eq("status", "approved")
      .order("created_at", { ascending: false });

    if (error) {
      logger.error("Public reviews fetch error:", error);
      return [];
    }

    const sorted = [...(data ?? [])].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    return sorted.slice(0, limit).map((r) => ({
      id: String(r.id),
      customerName: readStoredReviewText(r.customer_name) || "Customer",
      rating: Number(r.rating ?? 5),
      text: readStoredReviewText(r.text),
    }));
  } catch (err) {
    logger.error("Public reviews fetch error:", err);
    return [];
  }
}

/** Aggregate of all approved reviews for schema.org LocalBusiness. */
export async function fetchPublicReviewAggregate(): Promise<{
  ratingValue: number;
  reviewCount: number;
} | null> {
  const supabase = getServiceSupabase();

  try {
    const { data, error } = await supabase
      .from("reviews")
      .select("rating")
      .eq("status", "approved")
      .limit(500);

    if (error || !data?.length) {
      if (error) logger.error("Public review aggregate fetch error:", error);
      return null;
    }

    const ratings = data
      .map((r) => Number(r.rating))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!ratings.length) return null;

    const sum = ratings.reduce((acc, n) => acc + n, 0);
    return {
      ratingValue: sum / ratings.length,
      reviewCount: ratings.length,
    };
  } catch (err) {
    logger.error("Public review aggregate fetch error:", err);
    return null;
  }
}
