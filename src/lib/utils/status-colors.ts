/** Centralized status badge colors for bookings across the admin panel */
export const statusColors: Record<string, string> = {
  pending_approval: "bg-amber-100 text-amber-700",
  pending: "bg-yellow-100 text-yellow-700",
  confirmed: "bg-green-100 text-green-700",
  active: "bg-blue-100 text-blue-700",
  completed: "bg-fill text-ink-muted",
  cancelled: "bg-red-100 text-red-700",
  "no-show": "bg-orange-100 text-orange-700",
};

/** Background colors for calendar/timeline blocks */
export const statusBgColors: Record<string, string> = {
  pending_approval: "bg-amber-100",
  pending: "bg-yellow-100",
  confirmed: "bg-green-100",
  active: "bg-blue-100",
  completed: "bg-fill",
  cancelled: "bg-red-100",
  "no-show": "bg-orange-100",
};

/** Border colors for calendar/timeline blocks */
export const statusBorderColors: Record<string, string> = {
  pending_approval: "border-amber-400",
  pending: "border-yellow-400",
  confirmed: "border-green-400",
  active: "border-blue-400",
  completed: "border-gray-400",
  cancelled: "border-red-400",
  "no-show": "border-orange-400",
};

const STATUS_LABELS: Record<string, string> = {
  pending_approval: "Awaiting approval",
  pending: "Pending",
  confirmed: "Confirmed",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
  "no-show": "No-show",
};

/** Human label for a booking status (never shows raw snake_case to staff). */
export function formatStatusLabel(status: string | null | undefined): string {
  const key = status || "pending";
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  const spaced = key.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
