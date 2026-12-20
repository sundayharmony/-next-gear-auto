"use client";

import React from "react";
import {
  DollarSign,
  TrendingUp,
  BarChart3,
  Car,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DailyRevenueChart } from "./finances-daily-revenue-chart";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminCard,
  AdminSection,
} from "@/components/admin/admin-shell";
import { formatDate, getLocalYmd } from "@/lib/utils/date-helpers";
import { countInclusiveTripDays } from "@/lib/utils/turo-blocked-date";
import { StatCard } from "./finances-shared";
import type { FinanceBooking } from "./use-finances-data";

interface DailyRevenueDay {
  date: string;
  revenue: number;
  bookingCount: number;
  turoTripCount?: number;
  bookings?: FinanceBooking[];
  turoTripIds?: string[];
}

interface FinancesDailyRevenueViewProps {
  allTimeDailyRevenue: DailyRevenueDay[];
  dateRange: { from: string; to: string };
  onBack: () => void;
}

/** Every calendar day from the last `count` days of the range, zero-filled so gaps show. */
function lastDaysOfRange(byDate: Map<string, DailyRevenueDay>, to: string, from: string, count: number) {
  const out: DailyRevenueDay[] = [];
  const [y, m, d] = to.split("-").map(Number);
  const cursor = new Date(y, m - 1, d);
  for (let i = 0; i < count; i++) {
    const ymd = getLocalYmd(cursor);
    if (ymd < from) break;
    out.push(byDate.get(ymd) ?? { date: ymd, revenue: 0, bookingCount: 0, turoTripCount: 0 });
    cursor.setDate(cursor.getDate() - 1);
  }
  return out.reverse();
}

export function FinancesDailyRevenueView({
  allTimeDailyRevenue,
  dateRange,
  onBack,
}: FinancesDailyRevenueViewProps) {
  const totalRevenue = allTimeDailyRevenue.reduce((s, d) => s + d.revenue, 0);
  // Count each trip once, not once per day it earned.
  const tripIds = new Set<string>();
  allTimeDailyRevenue.forEach((d) => {
    d.bookings?.forEach((b) => tripIds.add(`b:${b.id}`));
    d.turoTripIds?.forEach((id) => tripIds.add(`t:${id}`));
  });
  const totalTrips = tripIds.size;
  const daysInRange = Math.max(1, countInclusiveTripDays(dateRange.from, dateRange.to));
  const avgPerDay = totalRevenue / daysInRange;
  const bestDay =
    allTimeDailyRevenue.length > 0
      ? allTimeDailyRevenue.reduce((best, d) => (d.revenue > best.revenue ? d : best), allTimeDailyRevenue[0])
      : null;
  const byDate = new Map(allTimeDailyRevenue.map((d) => [d.date, d]));
  const chartDays = lastDaysOfRange(byDate, dateRange.to, dateRange.from, 60);
  const rangeLabel = `${formatDate(dateRange.from)} – ${formatDate(dateRange.to)}`;

  return (
    <>
      <AdminPageHeader
        title="Daily Revenue"
        subtitle={`Day-by-day rental income, ${rangeLabel}`}
        onBack={onBack}
        backLabel="Back to finances"
      />
      <AdminPageBody>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard
            label="Total Revenue"
            value={`$${Math.round(totalRevenue).toLocaleString()}`}
            icon={<DollarSign className="h-4 w-4" />}
            accent="green"
          />
          <StatCard
            label="Trips"
            value={`${totalTrips}`}
            subtext="Bookings and Turo trips"
            icon={<Car className="h-4 w-4" />}
            accent="blue"
          />
          <StatCard
            label="Avg / Day"
            subtext={`Over ${daysInRange} days`}
            value={`$${Math.round(avgPerDay).toLocaleString()}`}
            icon={<BarChart3 className="h-4 w-4" />}
            accent="purple"
          />
          <StatCard
            label="Best Day"
            value={bestDay ? `$${bestDay.revenue.toLocaleString()}` : "$0"}
            subtext={bestDay ? formatDate(bestDay.date) : ""}
            icon={<TrendingUp className="h-4 w-4" />}
            accent="amber"
          />
        </div>

        <AdminSection
          title="Revenue Over Time"
          description={`Last ${chartDays.length} days of the range · ${allTimeDailyRevenue.length} days earned income`}
        >
          <AdminCard>
            <DailyRevenueChart
              days={chartDays}
              showStats={false}
              heightClass="h-52 sm:h-64 lg:h-72"
            />
          </AdminCard>
        </AdminSection>

        <AdminSection title="All Revenue by Day" description={`${allTimeDailyRevenue.length} days`}>
          <AdminCard>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-ink-dim text-xs uppercase tracking-wider">
                    <th scope="col" className="pb-3 font-medium">
                      Date
                    </th>
                    <th scope="col" className="pb-3 font-medium text-center">
                      Trips
                    </th>
                    <th scope="col" className="pb-3 font-medium text-right">
                      Revenue
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {allTimeDailyRevenue.map((day) => (
                    <tr key={day.date} className="hover:bg-fill-subtle transition-colors">
                      <td className="py-3 font-medium text-ink">
                        {new Date(day.date + "T00:00:00").toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                      <td className="py-3 text-center">
                        <Badge variant="secondary" className="text-xs">
                          {day.bookingCount + (day.turoTripCount ?? 0)}
                        </Badge>
                      </td>
                      <td className="py-3 text-right font-bold text-green-600">
                        ${day.revenue.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-hairline">
                    <td className="py-3 font-bold text-ink">Total</td>
                    <td className="py-3 text-center font-bold">{totalTrips}</td>
                    <td className="py-3 text-right font-bold text-green-600">
                      ${Math.round(totalRevenue).toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </AdminCard>
        </AdminSection>
      </AdminPageBody>
    </>
  );
}
