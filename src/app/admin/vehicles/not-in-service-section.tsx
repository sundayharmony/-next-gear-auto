"use client";

import Link from "next/link";
import { BadgeDollarSign, Loader2, RotateCcw } from "lucide-react";
import { AdminCard, AdminSection } from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getStaffVehicleDetailsHref } from "@/lib/admin/staff-vehicle-links";
import { getVehicleDisplayName, type Vehicle } from "@/lib/types";
import { formatDate } from "@/lib/utils/date-helpers";
import { outOfServiceLabel } from "@/lib/vehicles/service-status";

interface NotInServiceSectionProps {
  vehicles: Vehicle[];
  pathname: string;
  busyId: string | null;
  onRestore?: (vehicle: Vehicle) => void;
  onMarkSold?: (vehicle: Vehicle) => void;
}

export function NotInServiceSection({ vehicles, pathname, busyId, onRestore, onMarkSold }: NotInServiceSectionProps) {
  if (vehicles.length === 0) return null;
  return (
    <div className="mt-10">
      <AdminSection
        title={`Not in Service (${vehicles.length})`}
        description="Archived and sold vehicles. Hidden from customers and new bookings; their history still counts in your finances."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((vehicle) => {
            const info = vehicle.outOfService;
            if (!info) return null;
            const name = getVehicleDisplayName(vehicle);
            return (
              <AdminCard key={vehicle.id}>
                <div className="flex items-start justify-between gap-3">
                  <Link
                    href={getStaffVehicleDetailsHref(vehicle.id, pathname)}
                    className="font-semibold text-ink hover:text-violet-ink hover:underline"
                  >
                    {name}
                  </Link>
                  <Badge className={info.status === "sold" ? "bg-slate-800 text-white" : "bg-fill-strong text-ink-muted"}>
                    {outOfServiceLabel(info)}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-ink-dim">
                  {info.date ? `${info.status === "sold" ? "Sold" : "Since"} ${formatDate(info.date)}` : null}
                  {info.salePrice ? ` for $${info.salePrice.toLocaleString()}` : null}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={getStaffVehicleDetailsHref(vehicle.id, pathname)} aria-label={`View ${name}`}>View</Link>
                  </Button>
                  {onMarkSold && info.status === "archived" ? (
                    <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => onMarkSold(vehicle)} aria-label={`Mark ${name} as sold`}>
                      <BadgeDollarSign className="mr-1 h-3.5 w-3.5" aria-hidden /> Mark sold
                    </Button>
                  ) : null}
                  {onRestore ? (
                    <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => onRestore(vehicle)} aria-label={`Restore ${name}`}>
                      {busyId === vehicle.id ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : (
                        <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden />
                      )}
                      Restore
                    </Button>
                  ) : null}
                </div>
              </AdminCard>
            );
          })}
        </div>
      </AdminSection>
    </div>
  );
}
