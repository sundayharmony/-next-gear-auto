"use client";

import Link from "next/link";
import {
  ShieldBan,
  Trash2,
  Loader2,
  Car,
  Pencil,
  Ban,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getStaffVehicleDetailsHref } from "@/lib/admin/staff-vehicle-links";
import { isBlockedDateCancelled } from "@/lib/utils/blocked-dates";
import {
  type BlockedDate,
  formatBlockedDate,
  formatBlockedDateShort,
  formatBlockedTime,
  displayBlockedDateLocation,
} from "./blocked-dates-types";

export interface BlockedDatesGridProps {
  blocks: BlockedDate[];
  loading: boolean;
  today: string;
  pathname: string;
  editingId: string | null;
  deletingId: string | null;
  getVehicleName: (vehicleId: string) => string;
  onSelectDetail: (block: BlockedDate) => void;
  onStartEdit: (block: BlockedDate) => void;
  onDelete: (id: string) => void;
  onMarkCancelled?: (id: string) => void;
  cancellingId?: string | null;
}

export function BlockedDatesGrid({
  blocks,
  loading,
  today,
  pathname,
  editingId,
  deletingId,
  getVehicleName,
  onSelectDetail,
  onStartEdit,
  onDelete,
  onMarkCancelled,
  cancellingId,
}: BlockedDatesGridProps) {
  if (loading) {
    return (
      <div className="text-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-violet-600 mx-auto mb-2" />
        <p className="text-sm text-ink-dim">Loading blocked dates...</p>
      </div>
    );
  }

  if (blocks.length === 0) {
    return (
      <div className="text-center py-12 border-2 border-dashed border-hairline rounded-xl">
        <ShieldBan className="h-12 w-12 text-gray-300 mx-auto mb-3" />
        <h3 className="text-lg font-semibold text-ink-muted">No blocked dates</h3>
        <p className="text-sm text-ink-dim mt-1">
          Block dates manually or paste a Turo email to sync bookings.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {blocks.map((block) => {
        const dayCount =
          Math.ceil(
            (new Date(block.end_date + "T00:00:00").getTime() -
              new Date(block.start_date + "T00:00:00").getTime()) /
              86400000
          ) + 1;
        const isPast = block.end_date < today;
        const isCancelled = isBlockedDateCancelled(block);

        return (
          <div
            key={block.id}
            onClick={() => onSelectDetail(block)}
            className={`flex items-center justify-between rounded-lg border p-3 transition-colors ${
              isPast
                ? "bg-fill-subtle border-hairline opacity-60"
                : block.is_extension
                ? "bg-blue-50/40 border-blue-200 hover:border-blue-300"
                : "bg-white border-hairline hover:border-violet-200"
            }`}
          >
            <div className="flex items-center gap-4 min-w-0 flex-1">
              <div className="flex-shrink-0">
                <Car
                  className={`h-5 w-5 ${block.is_extension ? "text-blue-400" : "text-ink-dim"}`}
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">
                  <Link
                    href={getStaffVehicleDetailsHref(block.vehicle_id, pathname)}
                    onClick={(e) => e.stopPropagation()}
                    className="hover:text-violet-700 hover:underline"
                  >
                    {getVehicleName(block.vehicle_id)}
                  </Link>
                </p>
                <p className="text-xs text-ink-dim mt-0.5">
                  {formatBlockedDateShort(block.start_date)}
                  {block.pickup_time ? ` ${formatBlockedTime(block.pickup_time)}` : ""}
                  {" → "}
                  {formatBlockedDate(block.end_date)}
                  {block.return_time ? ` ${formatBlockedTime(block.return_time)}` : ""}
                  <span className="text-ink-dim ml-1">
                    ({dayCount} day{dayCount !== 1 ? "s" : ""})
                  </span>
                </p>
                {block.is_extension && block.original_end_date && (
                  <p className="text-xs text-blue-500 mt-0.5">
                    Originally ended {formatBlockedDate(block.original_end_date)}
                  </p>
                )}
                {(() => {
                  const locationLabel = displayBlockedDateLocation(block.location);
                  if (!locationLabel && block.earnings == null) return null;
                  return (
                    <p className="text-xs text-ink-dim mt-0.5">
                      {locationLabel && <span>{locationLabel}</span>}
                      {locationLabel && block.earnings != null && <span className="mx-1">·</span>}
                      {block.earnings != null && (
                        <span className="text-green-600 font-medium">
                          ${Number(block.earnings).toFixed(2)}
                        </span>
                      )}
                    </p>
                  );
                })()}
              </div>
            </div>

            <div className="flex items-center gap-3 flex-shrink-0 ml-3">
              {block.reason && (
                <span
                  className="text-xs text-ink-dim max-w-[200px] truncate hidden sm:inline"
                  title={block.reason}
                >
                  {block.reason}
                </span>
              )}
              {block.is_extension && (
                <Badge
                  variant="outline"
                  className="text-blue-700 border-blue-300 bg-blue-50 text-[10px]"
                  title={
                    block.original_end_date
                      ? `Originally ended ${block.original_end_date}`
                      : "Trip was extended"
                  }
                >
                  Extended
                </Badge>
              )}
              {isCancelled && (
                <Badge
                  variant="outline"
                  className="text-red-700 border-red-300 bg-red-50 text-[10px]"
                  title={
                    block.cancelled_at
                      ? `Cancelled ${new Date(block.cancelled_at).toLocaleString()}`
                      : "Cancelled"
                  }
                >
                  Cancelled
                </Badge>
              )}
              <Badge
                variant="outline"
                className={
                  block.source === "turo-email"
                    ? "text-blue-600 border-blue-200 bg-blue-50 text-[10px]"
                    : "text-ink-muted border-hairline bg-fill-subtle text-[10px]"
                }
              >
                {block.source === "turo-email" ? "Turo" : "Manual"}
              </Badge>
              {/* The row opens details on click; this gives keyboard and screen reader users the same. */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectDetail(block);
                }}
                className="p-1.5 rounded-lg text-ink-dim hover:text-violet-600 hover:bg-violet-50 transition-colors"
                aria-label={`View details: ${getVehicleName(block.vehicle_id)}, ${formatBlockedDateShort(block.start_date)} to ${formatBlockedDate(block.end_date)}`}
              >
                <Info className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartEdit(block);
                }}
                disabled={!!editingId}
                className="p-1.5 rounded-lg text-ink-dim hover:text-violet-600 hover:bg-violet-50 transition-colors disabled:opacity-50"
                aria-label={`Edit block: ${getVehicleName(block.vehicle_id)}, ${formatBlockedDateShort(block.start_date)}`}
              >
                <Pencil className="h-4 w-4" />
              </button>
              {block.source === "turo-email" && !isCancelled && onMarkCancelled && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarkCancelled(block.id);
                  }}
                  disabled={cancellingId === block.id}
                  className="p-1.5 rounded-lg text-ink-dim hover:text-amber-600 hover:bg-amber-50 transition-colors disabled:opacity-50"
                  aria-label={`Mark Turo trip cancelled: ${getVehicleName(block.vehicle_id)}, ${formatBlockedDateShort(block.start_date)}`}
                  title="Mark as cancelled (hides from calendar)"
                >
                  {cancellingId === block.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(block.id);
                }}
                disabled={deletingId === block.id}
                className="p-1.5 rounded-lg text-ink-dim hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                aria-label={`Remove block: ${getVehicleName(block.vehicle_id)}, ${formatBlockedDateShort(block.start_date)}`}
              >
                {deletingId === block.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
