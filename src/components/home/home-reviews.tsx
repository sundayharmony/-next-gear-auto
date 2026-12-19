import { Star } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { PublicReview } from "@/lib/reviews/public-reviews";

export function HomeReviews({ reviews }: { reviews: PublicReview[] }) {
  if (reviews.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      {reviews.map((review) => (
        <Card key={review.id} className="p-6">
          <div className="flex gap-1 mb-3">
            {Array.from({ length: review.rating }).map((_, i) => (
              <Star key={`filled-${review.id}-${i}`} className="h-4 w-4 fill-amber-400 text-amber-400" />
            ))}
            {Array.from({ length: 5 - review.rating }).map((_, i) => (
              <Star key={`empty-${review.id}-${i}`} className="h-4 w-4 text-ink-dim/30" />
            ))}
          </div>
          <p className="text-sm text-ink-muted leading-relaxed">
            &ldquo;{review.text}&rdquo;
          </p>
          <div className="mt-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-wash text-sm font-semibold text-violet-ink">
              {(review.customerName || "?")
                .split(" ")
                .map((n) => n[0] || "")
                .join("")}
            </div>
            <div>
              <p className="text-sm font-medium text-ink">
                {review.customerName}
              </p>
              <p className="text-xs text-ink-dim/75">Verified Renter</p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
