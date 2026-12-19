import Link from "next/link";
import { Users, Briefcase, Fuel, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { VehicleThumbnail } from "@/components/vehicle-thumbnail";
import { cn } from "@/lib/utils/cn";

export interface VehicleCardData {
  id: string;
  year: number;
  make: string;
  model: string;
  category: string;
  imageSrc?: string | null;
  description?: string | null;
  dailyRate: number;
  specs?: {
    passengers?: number | string | null;
    luggage?: number | string | null;
    fuelType?: string | null;
    transmission?: string | null;
  } | null;
  /** Omit to hide the availability badge. */
  isAvailable?: boolean;
}

interface VehicleCardProps {
  vehicle: VehicleCardData;
  /** Ring the card (e.g. picked for comparison). */
  selected?: boolean;
  /** Load the photo eagerly (first row above the fold). */
  priority?: boolean;
  className?: string;
}

/**
 * The fleet card used on the home page and the fleet list: photo on top, name, four
 * specs and the daily rate on a glass surface. The whole card links to the vehicle.
 */
export function VehicleCard({ vehicle, selected = false, priority = false, className }: VehicleCardProps) {
  const name = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const specs = vehicle.specs ?? {};

  return (
    <Link
      href={`/fleet/${vehicle.id}`}
      className={cn(
        "group surface surface-interactive flex h-full flex-col overflow-hidden rounded-card outline-none focus-visible:ring-2 focus-visible:ring-violet",
        selected && "ring-2 ring-violet",
        className
      )}
    >
      <div className="relative m-2 mb-0 aspect-[16/10] overflow-hidden rounded-[14px] bg-violet-wash">
        <VehicleThumbnail
          src={vehicle.imageSrc}
          alt={name}
          loading={priority ? "eager" : "lazy"}
          priority={priority}
          showPulseUntilLoad
          fallbackIconClassName="h-16 w-16 text-violet/40"
          imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
        />
        <Badge variant="outline" className="absolute left-2.5 top-2.5 border-white/60 bg-white/85 capitalize text-ink backdrop-blur-md">{vehicle.category}</Badge>
        {vehicle.isAvailable === undefined ? null : vehicle.isAvailable ? (
          <Badge variant="success" className="absolute bottom-2.5 right-2.5">
            Available
          </Badge>
        ) : (
          <Badge variant="danger" className="absolute bottom-2.5 right-2.5">
            Booked
          </Badge>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{name}</h3>
        {vehicle.description ? (
          <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{vehicle.description}</p>
        ) : null}

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-ink-muted">
          <Spec icon={Users} label="Seats" value={`${specs.passengers ?? "—"} seats`} />
          <Spec icon={Briefcase} label="Luggage" value={`${specs.luggage ?? "—"} bags`} />
          <Spec icon={Fuel} label="Fuel" value={specs.fuelType || "Gas"} />
          <Spec icon={Settings2} label="Transmission" value={specs.transmission || "Auto"} />
        </dl>

        <div className="mt-auto flex items-end justify-between border-t border-hairline pt-4">
          <p>
            <span className="text-2xl font-semibold tracking-[-0.03em] text-ink tabular-nums">
              ${formatRate(vehicle.dailyRate)}
            </span>
            <span className="text-sm text-ink-dim"> / day</span>
          </p>
          <span className="text-sm font-semibold text-violet-ink">View details</span>
        </div>
      </div>
    </Link>
  );
}

/** $35 for whole dollars, $49.99 otherwise. */
function formatRate(rate: number): string {
  const safe = Number.isFinite(rate) ? rate : 0;
  return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
}

function Spec({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="sr-only">{label}</dt>
      <Icon className="h-3.5 w-3.5 text-violet" aria-hidden />
      <dd>{value}</dd>
    </div>
  );
}
