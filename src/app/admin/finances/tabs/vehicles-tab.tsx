"use client";

import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { onActivateKeys } from "@/lib/utils/activate-keys";
import { SectionHeader, fmtCurrency } from "../finances-shared";
import type { FinancesTabProps } from "../finances-tab-types";

export function VehiclesTab({ dateRange, vehicleAnalytics, setSelectedVehicleId }: FinancesTabProps) {
  return (
          <div className="space-y-4">
            <SectionHeader
              title="Fleet Performance"
              subtitle={`Click any vehicle for full financial breakdown. ${dateRange.allTime ? "Expenses include" : "All time adds"} the price of cars bought outright.`}
            />
            {vehicleAnalytics.length === 0 ? (
              <p className="text-sm text-ink-dim text-center py-12">No vehicles found</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {vehicleAnalytics.map((v, idx) => (
                  <Card
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`View details for ${v.name}`}
                    onKeyDown={onActivateKeys(() => setSelectedVehicleId(v.id))}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer hover:shadow-lg hover:border-violet-200 transition-all rounded-2xl admin-card-press"
                    onClick={() => setSelectedVehicleId(v.id)}
                  >
                    <CardContent className="p-4 sm:p-5">
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <p className="font-bold text-ink">{v.name}</p>
                          <p className="text-xs text-ink-dim">{v.bookings} bookings · {v.bookedDays} days{v.serviceLabel ? ` · ${v.serviceLabel}` : ""}</p>
                        </div>
                        <div className={`text-xs font-bold px-2 py-1 rounded-full ${idx === 0 ? "bg-yellow-100 text-yellow-700" : idx === 1 ? "bg-fill text-ink-muted" : idx === 2 ? "bg-orange-100 text-orange-700" : "bg-fill-subtle text-ink-dim"}`}>
                          #{idx + 1}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-center">
                        <div>
                          <p className="text-lg font-bold text-green-600">{fmtCurrency(v.revenue)}</p>
                          <p className="text-xs text-ink-dim">Revenue</p>
                        </div>
                        <div>
                          <p className="text-lg font-bold text-red-600">{fmtCurrency(v.expenses)}</p>
                          <p className="text-xs text-ink-dim">Expenses</p>
                        </div>
                        <div>
                          <p className={`text-lg font-bold ${v.profit >= 0 ? "text-violet-600" : "text-red-600"}`}>
                            {fmtCurrency(v.profit)}
                          </p>
                          <p className="text-xs text-ink-dim">Profit</p>
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="flex justify-between text-xs text-ink-dim mb-1">
                          <span>Occupancy</span>
                          <span>{v.occupancy.toFixed(0)}%</span>
                        </div>
                        <div className="h-2 bg-fill rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${v.occupancy >= 60 ? "bg-green-500" : v.occupancy >= 30 ? "bg-amber-500" : "bg-red-400"}`}
                            style={{ width: `${v.occupancy}%` }}
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
  );
}

export default VehiclesTab;
