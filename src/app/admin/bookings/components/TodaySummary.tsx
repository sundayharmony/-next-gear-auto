"use client";

import { BookingRow } from "../types";
import { CarFront, CalendarCheck, AlertTriangle, CircleDollarSign } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface TodaySummaryProps {
  todayPickups: BookingRow[];
  todayReturns: BookingRow[];
  overdueBookings: BookingRow[];
  paymentDueBookings: BookingRow[];
  onSelectBooking: (booking: BookingRow) => void;
}

type Tone = "green" | "blue" | "red" | "amber";

const TONES: Record<Tone, { bar: string; icon: string; count: string }> = {
  green: { bar: "border-l-emerald-500", icon: "bg-emerald-50 text-emerald-600", count: "text-emerald-700" },
  blue: { bar: "border-l-blue-500", icon: "bg-blue-50 text-blue-600", count: "text-blue-700" },
  red: { bar: "border-l-red-500", icon: "bg-red-50 text-red-600", count: "text-red-700" },
  amber: { bar: "border-l-amber-500", icon: "bg-amber-50 text-amber-600", count: "text-amber-700" },
};

interface SummaryCardProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  tone: Tone;
  items: BookingRow[];
  emptyText: string;
  onSelectBooking: (booking: BookingRow) => void;
}

function SummaryCard({ icon: Icon, title, tone, items, emptyText, onSelectBooking }: SummaryCardProps) {
  const t = TONES[tone];
  const displayItems = items.slice(0, 3);
  const moreCount = Math.max(0, items.length - displayItems.length);

  return (
    <section
      aria-label={title}
      className={cn(
        "rounded-xl border border-gray-200/80 border-l-4 bg-white p-3.5 shadow-sm sm:p-4",
        t.bar
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", t.icon)}>
          <Icon className="h-4 w-4" />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-700">{title}</h3>
        <span className={cn("text-xl font-bold tabular-nums", items.length ? t.count : "text-gray-300")}>
          {items.length}
        </span>
      </div>
      {displayItems.length > 0 ? (
        <ul className="mt-2.5 space-y-1">
          {displayItems.map((booking) => (
            <li key={booking.id}>
              <button
                type="button"
                onClick={() => onSelectBooking(booking)}
                className="flex w-full min-w-0 items-baseline gap-1.5 rounded-md px-1.5 py-1 text-left text-xs hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                aria-label={`View booking for ${booking.customer_name}`}
              >
                <span className="truncate font-medium text-gray-900">{booking.customer_name || "Customer"}</span>
                <span className="truncate text-gray-500">{booking.vehicleName}</span>
              </button>
            </li>
          ))}
          {moreCount > 0 && <li className="px-1.5 text-xs font-medium text-gray-500">+{moreCount} more</li>}
        </ul>
      ) : (
        <p className="mt-2.5 px-1.5 text-xs text-gray-400">{emptyText}</p>
      )}
    </section>
  );
}

export function TodaySummary({
  todayPickups,
  todayReturns,
  overdueBookings,
  paymentDueBookings,
  onSelectBooking,
}: TodaySummaryProps) {
  if (
    todayPickups.length === 0 &&
    todayReturns.length === 0 &&
    overdueBookings.length === 0 &&
    paymentDueBookings.length === 0
  ) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SummaryCard
        icon={CarFront}
        title="Today's pickups"
        tone="green"
        items={todayPickups}
        emptyText="No confirmed pickups today."
        onSelectBooking={onSelectBooking}
      />
      <SummaryCard
        icon={CalendarCheck}
        title="Today's returns"
        tone="blue"
        items={todayReturns}
        emptyText="No returns due today."
        onSelectBooking={onSelectBooking}
      />
      <SummaryCard
        icon={AlertTriangle}
        title="Overdue returns"
        tone="red"
        items={overdueBookings}
        emptyText="Nothing overdue."
        onSelectBooking={onSelectBooking}
      />
      <SummaryCard
        icon={CircleDollarSign}
        title="Weekly payment due"
        tone="amber"
        items={paymentDueBookings}
        emptyText="No weekly payments due."
        onSelectBooking={onSelectBooking}
      />
    </div>
  );
}
