"use client";

import React, { useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, ArrowDown, Calendar, MapPin } from "lucide-react";
import { BookingRow, SortField, SortOrder } from "../types";
import { formatDate, formatTime, formatDateShort } from "@/lib/utils/date-helpers";
import { formatStatusLabel, statusColors } from "@/lib/utils/status-colors";
import { calculateRentalDays } from "@/lib/utils/price-calculator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AdminTableWrap } from "@/components/admin/admin-shell";
import { AdminEmptyState } from "@/components/admin/ui-feedback";
import { getStaffVehicleDetailsHref } from "@/lib/admin/staff-vehicle-links";
import {
  getBookingDisplayTotal,
  getDisplayReturnDate,
  parseRecurringBookingMeta,
} from "@/lib/utils/recurring-booking";
import BookingDocChips from "./BookingDocChips";

/**
 * Rental length for display only. calculateRentalDays throws on same-day or
 * inverted ranges (legacy rows, Turo imports); one bad row must not take down
 * the whole bookings list, so fall back to null and render a dash instead.
 */
function safeRentalDays(pickup: string | null | undefined, ret: string | null | undefined): number | null {
  if (!pickup || !ret) return null;
  try {
    return calculateRentalDays(pickup, ret);
  } catch {
    return pickup.slice(0, 10) === ret.slice(0, 10) ? 1 : null;
  }
}

interface BookingTableProps {
  bookings: BookingRow[];
  /** True while the first page of data is loading (shows skeleton rows, not "No bookings"). */
  loading?: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onSelectBooking: (booking: BookingRow) => void;
  onUpdateStatus: (bookingId: string, newStatus: string) => Promise<boolean> | boolean;
  updating: string | null;
  sortField: SortField;
  sortOrder: SortOrder;
  onSort: (field: SortField) => void;
  capabilities?: {
    canSeePricingByDefault: boolean;
  };
}

export default function BookingTable({
  bookings,
  loading = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onSelectBooking,
  onUpdateStatus,
  updating,
  sortField,
  sortOrder,
  onSort,
  capabilities,
}: BookingTableProps) {
  const pathname = usePathname();
  const canSeePricingByDefault = capabilities?.canSeePricingByDefault ?? true;
  const getOriginLabel = (origin?: string) => {
    if (origin === "turo") return "Turo";
    if (origin === "manager_panel") return "Manager";
    if (origin === "owner_panel") return "Owner";
    if (origin === "admin_panel") return "Admin";
    if (origin === "public_checkout") return "Public";
    return "Unknown";
  };

  const isTuroOccupancy = (booking: BookingRow) =>
    booking.occupancy_kind === "turo" || booking.id.startsWith("turo:");

  const selectableBookings = bookings.filter((b) => !isTuroOccupancy(b));
  const allSelected =
    selectableBookings.length > 0 && selectableBookings.every((b) => selectedIds.has(b.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const getStatusActions = (status: string): string[] => {
    switch (status) {
      case "pending":
        return ["confirmed"];
      case "confirmed":
        return ["active"];
      case "active":
        return ["completed"];
      case "completed":
        return [];
      default:
        return [];
    }
  };

  const getCanManage = (booking: BookingRow): boolean => booking.canManage !== false;
  const getWeekToWeekContractHref = (booking: BookingRow): string | null => {
    const meta = parseRecurringBookingMeta(booking.admin_notes);
    if (!meta.isRecurringLongTerm) return null;
    const params = new URLSearchParams({ bookingId: booking.id });
    if (meta.weeklyDueDay) {
      params.set("weeklyDueDay", meta.weeklyDueDay);
    }
    return `/week-to-week-contract?${params.toString()}`;
  };
  const getCanViewPricing = (booking: BookingRow): boolean => {
    if (booking.canViewPricing === true) return true;
    if (booking.canViewPricing === false) return false;
    return canSeePricingByDefault;
  };


  const getBalanceColor = (total: number, deposit: number): string => {
    const balance = total - deposit;
    if (balance <= 0.004) return "text-green-600";
    if (balance < total && balance > 0) return "text-amber-600";
    return "text-red-600";
  };

  const SortableHeader = ({ label, field }: { label: string; field: SortField }) => (
    <button
      onClick={() => onSort(field)}
      className="flex items-center gap-1 font-semibold hover:text-gray-700 transition-colors"
      aria-label={`Sort by ${label}${sortField === field ? ` (${sortOrder === "asc" ? "ascending" : "descending"})` : ""}`}
    >
      {label}
      {sortField === field && (sortOrder === "asc" ? <ArrowUp size={16} /> : <ArrowDown size={16} />)}
    </button>
  );

  const getStatusActionLabel = (action: string) => {
    if (action === "confirmed") return "Confirm";
    if (action === "active") return "Start";
    if (action === "completed") return "Complete";
    return action;
  };

  if (loading && bookings.length === 0) {
    return (
      <div className="space-y-2" role="status" aria-label="Loading bookings">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl border border-gray-200/80 bg-white" />
        ))}
      </div>
    );
  }

  // Empty state
  if (bookings.length === 0) {
    return (
      <AdminEmptyState
        title="No bookings found"
        description="Try adjusting your filters"
      />
    );
  }

  return (
    <>
      {/* ─── MOBILE CARD VIEW (< md) ─── */}
      <div className="md:hidden space-y-3">
        {/* Mobile sort controls */}
        <div className="flex items-center gap-2 text-xs text-gray-500 px-1">
          <span className="font-medium">Sort:</span>
          <button onClick={() => onSort("customer_name")} className={`px-2 py-1 rounded-full ${sortField === "customer_name" ? "bg-purple-100 text-purple-700 font-medium" : "bg-gray-100"}`}>
            Name {sortField === "customer_name" && (sortOrder === "asc" ? "↑" : "↓")}
          </button>
          <button onClick={() => onSort("pickup_date")} className={`px-2 py-1 rounded-full ${sortField === "pickup_date" ? "bg-purple-100 text-purple-700 font-medium" : "bg-gray-100"}`}>
            Date {sortField === "pickup_date" && (sortOrder === "asc" ? "↑" : "↓")}
          </button>
          <button onClick={() => onSort("total_price")} className={`px-2 py-1 rounded-full ${sortField === "total_price" ? "bg-purple-100 text-purple-700 font-medium" : "bg-gray-100"}`}>
            Price {sortField === "total_price" && (sortOrder === "asc" ? "↑" : "↓")}
          </button>
        </div>

        {bookings.map((booking) => {
          const turoRow = isTuroOccupancy(booking);
          const isSelected = selectedIds.has(booking.id);
          const displayReturnDate = getDisplayReturnDate(
            booking.return_date,
            booking.admin_notes,
            booking.effective_return_date
          );
          const rentalDays = safeRentalDays(booking.pickup_date, displayReturnDate);
          const statusActions =
            !turoRow && getCanManage(booking) ? getStatusActions(booking.status) : [];
          const recurringMeta = parseRecurringBookingMeta(booking.admin_notes);
          const showRecurringBadge = recurringMeta.isRecurringLongTerm;
          const canViewPricing = getCanViewPricing(booking);
          const weekToWeekContractHref =
            booking.status === "confirmed" || booking.status === "active"
              ? getWeekToWeekContractHref(booking)
              : null;
          const displayTotal = getBookingDisplayTotal(booking);
          const balance = displayTotal - (booking.deposit ?? 0);
          const balanceColor = getBalanceColor(displayTotal, booking.deposit ?? 0);

          return (
            <Card
              key={booking.id}
              className={`p-4 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${isSelected ? "bg-purple-50 ring-1 ring-purple-300" : "hover:bg-gray-50"}`}
              onClick={() => onSelectBooking(booking)}
              onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectBooking(booking);
                }
              }}
              tabIndex={0}
              role="button"
              aria-label={`Open booking for ${booking.customer_name || "customer"}`}
            >
              {/* Top row: customer + status */}
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={turoRow}
                    title={turoRow ? "Turo trips cannot be selected for bulk actions" : undefined}
                    onChange={() => onToggleSelect(booking.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select booking for ${booking.customer_name || "customer"}`}
                    className="h-4 w-4 rounded border-gray-300 cursor-pointer accent-purple-600 shrink-0 mt-0.5 disabled:opacity-40"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 text-sm truncate">{booking.customer_name || "Unknown"}</p>
                    <p className="text-xs text-gray-500 truncate">{booking.customer_email || "No email"}</p>
                    {getOriginLabel(booking.origin_channel) !== "Unknown" ? (
                      <p className="text-[10px] text-gray-400 uppercase tracking-wide mt-0.5">via {getOriginLabel(booking.origin_channel)}</p>
                    ) : null}
                    {showRecurringBadge && (
                      <Badge variant="secondary" className="mt-1 text-[10px] px-1.5 py-0 bg-purple-100 text-purple-800">
                        Recurring LT
                      </Badge>
                    )}
                  </div>
                </div>
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium shrink-0 ${statusColors[booking.status || "pending"] || "bg-gray-200 text-gray-800"}`}>
                  {formatStatusLabel(booking.status)}
                </span>
              </div>

              {/* Vehicle */}
              <p className="text-sm text-gray-700 mb-2 truncate">
                <Link
                  href={getStaffVehicleDetailsHref(booking.vehicle_id, pathname)}
                  className="hover:text-purple-700 hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  {booking.vehicleName || "Unknown Vehicle"}
                </Link>
              </p>

              {/* Dates row */}
              <div className="flex items-center gap-2 text-sm text-gray-600 mb-2">
                <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <span>{formatDateShort(booking.pickup_date)} → {formatDateShort(displayReturnDate)}</span>
                {rentalDays !== null && <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{rentalDays}d</Badge>}
              </div>

              {/* Times & Location */}
              {(booking.pickup_time || booking.pickup_location_name || (turoRow && booking.turo_location)) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 mb-3">
                  {booking.pickup_time && (
                    <span>{formatTime(booking.pickup_time)}{booking.return_time ? ` – ${formatTime(booking.return_time)}` : ""}</span>
                  )}
                  {booking.pickup_location_name && (
                    <span className="flex items-center gap-0.5 min-w-0 flex-1">
                      <MapPin className="h-3 w-3 shrink-0" /> <span className="truncate">{booking.pickup_location_name}</span>
                    </span>
                  )}
                  {turoRow && booking.turo_location && (
                    <span className="flex items-center gap-0.5 min-w-0 flex-1">
                      <MapPin className="h-3 w-3 shrink-0" /> <span className="truncate">{booking.turo_location}</span>
                    </span>
                  )}
                </div>
              )}

              {/* Bottom row: price + balance + doc icons + actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
                <div className="flex items-center gap-3">
                  {canViewPricing && (displayTotal > 0 || !turoRow) ? (
                    <>
                      <span className="font-semibold text-gray-900 text-sm">
                        ${displayTotal.toFixed(2)}
                      </span>
                      {!turoRow ? (
                        <span className={`text-xs font-medium ${balanceColor}`}>
                          {balance <= 0.004 ? (balance < -0.004 ? `$${Math.abs(balance).toFixed(2)} credit` : "Paid") : `$${balance.toFixed(2)} due`}
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <BookingDocChips booking={booking} turo={turoRow} />

                  {/* Quick action buttons */}
                  {(statusActions.length > 0 || weekToWeekContractHref) && (
                    <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                      {weekToWeekContractHref && (
                        <Button asChild size="sm" variant="outline" className="text-xs h-7 px-2">
                          <Link href={weekToWeekContractHref} target="_blank" rel="noopener noreferrer">
                            W2W Contract
                          </Link>
                        </Button>
                      )}
                      {statusActions.map((action) => (
                        <Button
                          key={action}
                          size="sm"
                          variant="outline"
                          onClick={() => onUpdateStatus(booking.id, action)}
                          disabled={updating === booking.id}
                          className="text-xs h-7 px-2"
                        >
                          {getStatusActionLabel(action)}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* ─── DESKTOP TABLE VIEW (>= md) ─── */}
      <AdminTableWrap className="hidden md:block">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200">
              <th className="px-4 py-3 text-left" scope="col">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleSelectAll}
                  className="rounded border-gray-300 cursor-pointer accent-purple-600"
                  aria-label="Select all bookings"
                />
              </th>
              <th className="px-4 py-3 text-left" scope="col">
                <SortableHeader label="Customer" field="customer_name" />
              </th>
              <th className="px-4 py-3 text-left font-semibold" scope="col">Vehicle</th>
              <th className="px-4 py-3 text-left" scope="col">
                <SortableHeader label="Dates" field="pickup_date" />
              </th>
              <th className="px-4 py-3 text-left" scope="col">
                <SortableHeader label="Total" field="total_price" />
              </th>
              <th className="px-4 py-3 text-left font-semibold hidden lg:table-cell" scope="col">Balance</th>
              <th className="px-4 py-3 text-left" scope="col">
                <SortableHeader label="Status" field="status" />
              </th>
              <th className="px-4 py-3 text-left font-semibold" scope="col">Docs</th>
              <th className="px-4 py-3 text-left font-semibold" scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((booking) => {
              const turoRow = isTuroOccupancy(booking);
              const isSelected = selectedIds.has(booking.id);
              const displayReturnDate = getDisplayReturnDate(
                booking.return_date,
                booking.admin_notes,
                booking.effective_return_date
              );
              const rentalDays = safeRentalDays(booking.pickup_date, displayReturnDate);
              const statusActions =
                !turoRow && getCanManage(booking) ? getStatusActions(booking.status) : [];
              const recurringMeta = parseRecurringBookingMeta(booking.admin_notes);
              const showRecurringBadge = recurringMeta.isRecurringLongTerm;
              const canViewPricing = getCanViewPricing(booking);
              const weekToWeekContractHref =
                booking.status === "confirmed" || booking.status === "active"
                  ? getWeekToWeekContractHref(booking)
                  : null;
              const displayTotal = getBookingDisplayTotal(booking);
              const balance = displayTotal - (booking.deposit ?? 0);
              const balanceColor = getBalanceColor(displayTotal, booking.deposit ?? 0);

              return (
                <tr
                  key={booking.id}
                  onClick={() => onSelectBooking(booking)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectBooking(booking);
                    }
                  }}
                  tabIndex={0}
                  aria-label={`Open booking for ${booking.customer_name || "customer"}`}
                  className={`border-b border-gray-200 cursor-pointer transition-colors focus-visible:outline-none focus-visible:bg-purple-50 ${
                    isSelected ? "bg-purple-50 hover:bg-purple-100" : "hover:bg-gray-50"
                  }`}
                >
                  {/* Checkbox */}
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={turoRow}
                      title={turoRow ? "Turo trips cannot be selected for bulk actions" : undefined}
                      onChange={() => onToggleSelect(booking.id)}
                      aria-label={`Select booking for ${booking.customer_name || "customer"}`}
                      className="rounded border-gray-300 cursor-pointer accent-purple-600 disabled:opacity-40"
                    />
                  </td>

                  {/* Customer */}
                  <td className="px-4 py-3">
                    <div className="max-w-xs">
                      <div className="font-semibold text-gray-900 truncate">{booking.customer_name || "Unknown"}</div>
                      <div className="text-xs text-gray-500 truncate">{booking.customer_email || "No email"}</div>
                      {getOriginLabel(booking.origin_channel) !== "Unknown" ? (
                        <div className="text-[10px] text-gray-400 uppercase tracking-wide mt-0.5">via {getOriginLabel(booking.origin_channel)}</div>
                      ) : null}
                      {showRecurringBadge && (
                        <Badge variant="secondary" className="mt-1 text-[10px] px-1.5 py-0 bg-purple-100 text-purple-800">
                          Recurring LT
                        </Badge>
                      )}
                    </div>
                  </td>

                  {/* Vehicle */}
                  <td className="px-4 py-3">
                    <div className="truncate text-gray-700">
                      <Link
                        href={getStaffVehicleDetailsHref(booking.vehicle_id, pathname)}
                        className="hover:text-purple-700 hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {booking.vehicleName || "Unknown Vehicle"}
                      </Link>
                    </div>
                  </td>

                  {/* Dates */}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="min-w-[9.5rem]">
                        <div className="whitespace-nowrap text-gray-900">{formatDateShort(booking.pickup_date)}</div>
                        <div className="whitespace-nowrap text-gray-500">→ {formatDateShort(displayReturnDate)}</div>
                        <div className="text-xs text-gray-500">
                          {booking.pickup_time && formatTime(booking.pickup_time)}
                          {booking.pickup_time && booking.return_time && " – "}
                          {booking.return_time && formatTime(booking.return_time)}
                        </div>
                        {(booking.pickup_location_name || (turoRow && booking.turo_location)) && (
                          <p className="text-[11px] text-gray-400 mt-0.5 truncate max-w-[140px] flex items-center gap-1">
                            <MapPin className="h-3 w-3 flex-shrink-0" />
                            {booking.pickup_location_name || booking.turo_location}
                          </p>
                        )}
                      </div>
                      {rentalDays !== null && (
                        <Badge variant="secondary" className="whitespace-nowrap text-xs">
                          {rentalDays}d
                        </Badge>
                      )}
                    </div>
                  </td>

                  {/* Total */}
                  <td className="px-4 py-3">
                    {canViewPricing && (displayTotal > 0 || !turoRow) ? (
                      <div className="font-semibold text-gray-900">${displayTotal.toFixed(2)}</div>
                    ) : (
                      <div className="text-xs text-gray-400">—</div>
                    )}
                  </td>

                  {/* Balance */}
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {turoRow ? (
                      <div className="text-xs text-gray-400">—</div>
                    ) : canViewPricing ? (
                      <div className={`font-semibold tabular-nums ${balanceColor}`}>
                        {balance < -0.004 ? `−$${Math.abs(balance).toFixed(2)}` : `$${Math.max(0, balance).toFixed(2)}`}
                      </div>
                    ) : (
                      <div className="text-xs text-gray-400">—</div>
                    )}
                  </td>

                  {/* Status */}
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${statusColors[booking.status || "pending"] || "bg-gray-200 text-gray-800"}`} >
                      {formatStatusLabel(booking.status)}
                    </span>
                  </td>

                  {/* Document Indicators */}
                  <td className="px-4 py-3 min-w-[170px]">
                    <BookingDocChips booking={booking} turo={turoRow} />
                  </td>

                  {/* Actions */}
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex gap-1">
                      {weekToWeekContractHref && (
                        <Button asChild size="sm" variant="outline" className="text-xs">
                          <Link
                            href={weekToWeekContractHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open week-to-week contract for ${booking.customer_name || "this booking"}`}
                          >
                            W2W
                          </Link>
                        </Button>
                      )}
                      {statusActions.map((action) => (
                        <Button
                          key={action}
                          size="sm"
                          variant="outline"
                          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            onUpdateStatus(booking.id, action);
                          }}
                          disabled={updating === booking.id}
                          className="text-xs"
                          aria-label={`${getStatusActionLabel(action)} booking for ${booking.customer_name || "customer"}`}
                        >
                          {getStatusActionLabel(action)}
                        </Button>
                      ))}
                      {statusActions.length === 0 && !weekToWeekContractHref && <span className="text-xs text-gray-400">—</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </AdminTableWrap>
    </>
  );
}
