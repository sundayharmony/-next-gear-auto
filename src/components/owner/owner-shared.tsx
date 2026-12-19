"use client";

import React from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
} from "@/components/ui/modal";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate } from "@/lib/utils/date-helpers";
import type {
  OwnerBooking,
  OwnerBookingStatus,
  PayoutStatus,
} from "@/lib/types";
import { isOwnerTuroBooking } from "@/lib/owner/finance";

const STATUS_STYLES: Record<OwnerBookingStatus, string> = {
  upcoming: "bg-blue-100 text-blue-700",
  active: "bg-green-100 text-green-700",
  completed: "bg-fill-strong text-ink-muted",
  cancelled: "bg-red-100 text-red-700",
};

const STATUS_LABELS: Record<OwnerBookingStatus, string> = {
  upcoming: "Upcoming",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function OwnerStatusBadge({ status }: { status: OwnerBookingStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLES[status])}>
      {STATUS_LABELS[status]}
    </span>
  );
}

const PAYOUT_STYLES: Record<PayoutStatus, string> = {
  pending: "bg-amber-100 text-amber-700",
  issued: "bg-indigo-100 text-indigo-700",
  paid: "bg-emerald-100 text-emerald-700",
};

export function PayoutStatusBadge({ status }: { status: PayoutStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize", PAYOUT_STYLES[status])}>
      {status}
    </span>
  );
}

function Row({ label, value, strong, negative }: { label: string; value: string; strong?: boolean; negative?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className={cn("text-sm", strong ? "font-semibold text-ink" : "text-ink-dim")}>{label}</span>
      <span className={cn("text-sm tabular-nums", strong ? "font-bold text-ink" : "text-ink-muted", negative && "text-red-600")}>
        {value}
      </span>
    </div>
  );
}

/** Booking detail + payout breakdown shown when an owner clicks a booking. */
export function OwnerBookingDetailModal({
  booking,
  onClose,
}: {
  booking: OwnerBooking | null;
  onClose: () => void;
}) {
  if (!booking) return null;
  const isTuro = isOwnerTuroBooking(booking);

  return (
    <Modal open={!!booking} onOpenChange={(o) => { if (!o) onClose(); }}>
      <ModalContent className="sm:max-w-md">
        <ModalHeader>
          <ModalTitle>{isTuro ? "Turo Trip" : "Booking Details"}</ModalTitle>
        </ModalHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{booking.vehicleName}</p>
              <p className="text-xs text-ink-dim">
                {isTuro ? `Guest: ${booking.customerName}` : `Booking #${booking.id}`}
              </p>
            </div>
            {isTuro ? (
              <span className="inline-flex shrink-0 items-center rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-teal-800">
                Turo · {booking.status}
              </span>
            ) : (
              <OwnerStatusBadge status={booking.status} />
            )}
          </div>

          <div className="rounded-lg bg-fill-subtle p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-ink-dim">Rental Dates</span>
              <span className="font-medium text-ink">{formatDate(booking.pickupDate)} → {formatDate(booking.returnDate)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-ink-dim">Rental Days</span>
              <span className="font-medium text-ink">{booking.rentalDays}</span>
            </div>
          </div>

          {booking.grossRevenue > 0 && (
            <div className="rounded-lg border border-hairline px-3">
              <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-ink-dim/75">
                {isTuro ? "Estimated share (Turo trip)" : "Revenue & Profit"}
              </p>
              <Row label="Trip Revenue" value={formatCurrency(booking.grossRevenue)} />
              {!isTuro && (
                <>
                  <Row label="Processing Fees" value={`− ${formatCurrency(booking.processingFees)}`} negative />
                  <Row label="Other Expenses" value={`− ${formatCurrency(booking.otherExpenses)}`} negative />
                </>
              )}
              <div className="border-t border-hairline">
                <Row label="Net Revenue" value={formatCurrency(booking.netRevenue)} strong />
              </div>
              <Row label={`Platform Fees (${100 - booking.ownerPercentage}%)`} value={`− ${formatCurrency(booking.platformFees)}`} negative />
              <div className="border-t border-hairline">
                <Row label={`Your Profit (${booking.ownerPercentage}%)`} value={formatCurrency(booking.ownerPayout)} strong />
              </div>
            </div>
          )}

          {!isTuro && (
            <div className="flex items-center justify-between rounded-lg bg-fill-subtle p-3 text-sm">
              <span className="text-ink-dim">Payout Status</span>
              <div className="flex items-center gap-2">
                <PayoutStatusBadge status={booking.payoutStatus} />
                {booking.payoutDate && <span className="text-xs text-ink-dim">{formatDate(booking.payoutDate)}</span>}
              </div>
            </div>
          )}

          {isTuro && (
            <p className="text-xs text-ink-dim">
              Synced from Turo email. Payout for Turo trips is tracked separately from website bookings.
            </p>
          )}
        </div>
      </ModalContent>
    </Modal>
  );
}
