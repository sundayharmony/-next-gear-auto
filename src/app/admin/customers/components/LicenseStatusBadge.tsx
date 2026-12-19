import { cn } from "@/lib/utils/cn";
import { LICENSE_STATUS_LABEL, type LicenseStatus } from "@/lib/customers/license-summary";

const TONE: Record<LicenseStatus, string> = {
  verified: "bg-green-50 border-green-200 text-green-700",
  expiring: "bg-amber-50 border-amber-200 text-amber-800",
  expired: "bg-red-50 border-red-200 text-red-700",
  photo_only: "bg-blue-50 border-blue-200 text-blue-700",
  missing: "bg-fill-subtle border-hairline text-ink-muted",
};

/**
 * Plain-word license status. Without license data (manager panel) a photo only reads "ID photo on file".
 */
export function LicenseStatusBadge({
  status,
  showLicense,
  className,
}: {
  status: LicenseStatus;
  showLicense: boolean;
  className?: string;
}) {
  const label = !showLicense && status === "photo_only" ? "ID photo on file" : LICENSE_STATUS_LABEL[status];
  const tone = !showLicense && status === "photo_only" ? TONE.verified : TONE[status];
  return (
    <span className={cn("inline-flex items-center rounded-full border px-1.5 text-[11px] font-medium leading-4", tone, className)}>
      {label}
    </span>
  );
}
