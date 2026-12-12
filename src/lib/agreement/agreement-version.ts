import { createHash } from "crypto";
import {
  RENTAL_AGREEMENT_INLINE_SECTIONS,
  RENTAL_AGREEMENT_SUPPLEMENT_SECTIONS,
} from "@/lib/agreement/rental-agreement-terms";

import { AGREEMENT_VERSION } from "@/lib/agreement/agreement-version-id";

export { AGREEMENT_VERSION };

export function computeAgreementContentHash(): string {
  const payload = JSON.stringify({
    version: AGREEMENT_VERSION,
    inline: RENTAL_AGREEMENT_INLINE_SECTIONS,
    supplement: RENTAL_AGREEMENT_SUPPLEMENT_SECTIONS,
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}
