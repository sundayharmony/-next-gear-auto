import { AlertTriangle, CheckCircle2, FileQuestion, FileText } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import {
  REGISTRATION_BADGE_CLASS,
  registrationStatus,
  type RegistrationStatus,
} from "@/lib/vehicles/registration-status";

const ICONS = {
  ok: CheckCircle2,
  expiring: AlertTriangle,
  expired: AlertTriangle,
  "no-date": FileText,
  missing: FileQuestion,
} as const;

export function RegistrationBadge({
  status,
  prefix = "Registration",
  className,
}: {
  status: RegistrationStatus;
  prefix?: string;
  className?: string;
}) {
  const Icon = ICONS[status.state];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        REGISTRATION_BADGE_CLASS[status.state],
        className
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden />
      {prefix ? `${prefix}: ` : ""}
      {status.label}
    </span>
  );
}

/** Badge from the summary fields the admin vehicles API returns. */
export function VehicleRegistrationBadge({
  docCount,
  expiresOn,
  className,
}: {
  docCount: number | undefined;
  expiresOn: string | null | undefined;
  className?: string;
}) {
  if (docCount === undefined) return null;
  return <RegistrationBadge status={registrationStatus(docCount, expiresOn)} className={className} />;
}
