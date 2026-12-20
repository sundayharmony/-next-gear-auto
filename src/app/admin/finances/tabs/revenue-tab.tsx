"use client";

import React from "react";
import {
  DollarSign,
  TrendingUp,
  BarChart3,
  Car,
  Plus,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from "recharts";
import {
  formatAxisCurrency,
  formatWholeCurrency,
  isPartialMonth,
  longMonthLabel,
  niceTicks,
} from "@/lib/finance/chart-data";
import { CHART_COLORS, ChartTooltipCard, QUIET_AXIS, hoveredRow } from "../finances-chart-kit";
import { formatDate } from "@/lib/utils/date-helpers";
import { prorateBookingRevenueInRange } from "@/lib/finance/booking-proration";
import { getVehicleDisplayName } from "@/lib/types";
import { StatCard, SectionHeader, fmtCurrency } from "../finances-shared";
import type { FinancesTabProps } from "../finances-tab-types";
import { formatStatusLabel } from "@/lib/utils/status-colors";
import { onActivateKeys } from "@/lib/utils/activate-keys";

export function RevenueTab(props: FinancesTabProps) {
  const {
    dateRange,
    summaryData,
    revenueByMonth,
    turoRevenueEntries,
    revenueBookings,
    tripExpenseTotalsByBlockedId,
    vehicleMap,
    setActiveTab,
    setAddingExpense,
    setNewExpense,
    setSelectedVehicleId,
  } = props;

  // Skip empty months before the first income so "this year" doesn't open with blank columns.
  const firstEarning = revenueByMonth.findIndex((m) => m.revenue > 0);
  const monthlyRevenue = firstEarning === -1 ? [] : revenueByMonth.slice(firstEarning);
  const revenueTicks = niceTicks(0, Math.max(0, ...monthlyRevenue.map((m) => m.revenue)));

  return (
          <div className="space-y-6">
            {/* Summary Stats */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <StatCard
                label="Total Revenue"
                value={fmtCurrency(summaryData.totalRevenue)}
                icon={<DollarSign className="h-4 w-4" />}
                accent="green"
              />
              <StatCard
                label="Total Bookings"
                value={`${summaryData.totalBookings}`}
                icon={<Car className="h-4 w-4" />}
                accent="blue"
              />
              <StatCard
                label="Avg per Booking"
                value={fmtCurrency(summaryData.avgBookingValue)}
                icon={<BarChart3 className="h-4 w-4" />}
                accent="purple"
              />
              <StatCard
                label="Best Month"
                value={fmtCurrency(Math.max(0, ...revenueByMonth.map((m) => m.revenue)))}
                icon={<TrendingUp className="h-4 w-4" />}
                accent="amber"
              />
            </div>

            {/* Revenue by Month Chart */}
            <Card className="rounded-2xl">
              <CardContent className="p-4 sm:p-5">
                <SectionHeader
                  title="Revenue by Month"
                  subtitle="Rental income by month (bookings and Turo)"
                />
                {monthlyRevenue.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-ink-dim">
                    <BarChart3 className="h-8 w-8 mb-2" />
                    <p className="text-sm">No revenue data for the selected date range</p>
                  </div>
                ) : (
                  <div className="h-56 sm:h-72 lg:h-80">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart data={monthlyRevenue} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
                        <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
                        <XAxis dataKey="month" {...QUIET_AXIS} interval="preserveStartEnd" minTickGap={4} tickMargin={8} />
                        <YAxis {...QUIET_AXIS} width={44} ticks={revenueTicks} domain={[0, revenueTicks[revenueTicks.length - 1]]} tickFormatter={(v: number) => formatAxisCurrency(v)} />
                        <Tooltip
                          cursor={{ fill: CHART_COLORS.cursor }}
                          content={({ active, payload }) => {
                            const row = hoveredRow<(typeof monthlyRevenue)[number]>(active, payload);
                            if (!row) return null;
                            return (
                              <ChartTooltipCard
                                title={longMonthLabel(row.date)}
                                note={isPartialMonth(row.date, dateRange.to) ? "Month to date" : undefined}
                                rows={[
                                  { color: CHART_COLORS.income, label: "Income", value: formatWholeCurrency(row.revenue), strong: true },
                                  { label: "Direct bookings", value: String(row.bookings) },
                                ]}
                              />
                            );
                          }}
                        />
                        <Bar dataKey="revenue" name="Income" fill={CHART_COLORS.income} radius={[4, 4, 0, 0]} maxBarSize={28}>
                          {monthlyRevenue.map((m) => (
                            <Cell key={m.date} fillOpacity={isPartialMonth(m.date, dateRange.to) ? 0.45 : 1} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Turo trips in range — revenue from earnings/reason; trip-level expenses */}
            <Card className="rounded-2xl">
              <CardContent className="p-4 sm:p-5">
                <SectionHeader
                  title="Turo trips"
                  subtitle={`${turoRevenueEntries.length} in date range — add gas, rideshare, or other trip costs`}
                />
                {turoRevenueEntries.length === 0 ? (
                  <p className="text-sm text-ink-dim text-center py-8">No Turo blocks in this range</p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {turoRevenueEntries.map((trip) => {
                      const vehicle = vehicleMap.get(trip.vehicle_id);
                      const tripCosts = tripExpenseTotalsByBlockedId.get(trip.id) || 0;
                      const net = trip.revenue - tripCosts;
                      const isPartialRange =
                        trip.fullRevenue > 0 &&
                        Math.abs(trip.revenue - trip.fullRevenue) > 0.01;
                      return (
                        <div
                          key={trip.id}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-xl bg-teal-50/80 border border-teal-100"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-ink truncate">
                              {vehicle ? getVehicleDisplayName(vehicle) : trip.vehicle_id}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {formatDate(trip.start_date)} – {formatDate(trip.end_date)}
                            </p>
                            {trip.revenue <= 0 && (
                              <p className="text-[11px] text-amber-700 mt-0.5">No payout parsed — check blocked date reason text</p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
                            <div className="text-right text-xs sm:text-sm">
                              <span className="text-ink-dim">Revenue </span>
                              <span className="font-semibold text-green-700">${trip.revenue.toFixed(2)}</span>
                              {isPartialRange && (
                                <span className="text-ink-dim text-[11px] ml-1">
                                  (of ${trip.fullRevenue.toFixed(2)} trip)
                                </span>
                              )}
                              <span className="text-ink-dim mx-1">·</span>
                              <span className="text-ink-dim">Costs </span>
                              <span className="font-semibold text-red-600">${tripCosts.toFixed(2)}</span>
                              <span className="text-ink-dim mx-1">·</span>
                              <span className="text-ink-dim">Net </span>
                              <span className={`font-bold ${net >= 0 ? "text-teal-800" : "text-red-700"}`}>${net.toFixed(2)}</span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="text-xs border-teal-300 text-teal-800 hover:bg-teal-100"
                              onClick={() => {
                                setNewExpense({
                                  vehicleId: trip.vehicle_id,
                                  blockedDateId: trip.id,
                                  category: "fuel",
                                  amount: "",
                                  description: "",
                                  date: trip.start_date,
                                });
                                setActiveTab("expenses");
                                setAddingExpense(true);
                              }}
                            >
                              <Plus className="h-3 w-3 mr-1" />
                              Add expense
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Detailed Bookings List */}
            <Card className="rounded-2xl">
              <CardContent className="p-4 sm:p-5">
                <SectionHeader
                  title="Bookings"
                  subtitle={`${revenueBookings.length} bookings in range — tap to view vehicle`}
                />
                {revenueBookings.length === 0 ? (
                  <p className="text-sm text-ink-dim text-center py-8">No revenue bookings found</p>
                ) : (
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {revenueBookings
                      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                      .map((booking) => {
                        const vehicle = vehicleMap.get(booking.vehicle_id);
                        const rangeRevenue = prorateBookingRevenueInRange(
                          booking.total_price ?? 0,
                          booking.pickup_date,
                          booking.return_date,
                          dateRange.from,
                          dateRange.to
                        );
                        const isPartialRange =
                          (booking.total_price ?? 0) > 0 &&
                          Math.abs(rangeRevenue - (booking.total_price ?? 0)) > 0.01;
                        return (
                          <div
                            key={booking.id}
                            className="flex items-center justify-between p-3 rounded-xl bg-fill-subtle hover:bg-fill transition-colors cursor-pointer admin-card-press focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-violet/30"
                            onClick={() => vehicle && setSelectedVehicleId(vehicle.id)}
                            role={vehicle ? "button" : undefined}
                            tabIndex={vehicle ? 0 : undefined}
                            onKeyDown={vehicle ? onActivateKeys(() => setSelectedVehicleId(vehicle.id)) : undefined}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0 bg-green-500">
                                  <DollarSign className="h-4 w-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium">
                                    {vehicle ? getVehicleDisplayName(vehicle) : "Unknown Vehicle"}
                                  </p>
                                  <p className="text-xs text-ink-dim">
                                    {formatDate(booking.pickup_date)} – {formatDate(booking.return_date)}
                                  </p>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <div>
                                <Badge
                                  variant="secondary"
                                  className={`text-xs ${
                                    booking.status === "completed"
                                      ? "bg-green-100 text-green-700"
                                      : booking.status === "active"
                                      ? "bg-blue-100 text-blue-700"
                                      : "bg-fill text-ink-muted"
                                  }`}
                                >
                                  {formatStatusLabel(booking.status)}
                                </Badge>
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-semibold text-green-600 whitespace-nowrap">
                                  ${rangeRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </p>
                                {isPartialRange && (
                                  <p className="text-[11px] text-ink-dim whitespace-nowrap">
                                    of ${(booking.total_price ?? 0).toLocaleString()} trip
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
  );
}

export default RevenueTab;
