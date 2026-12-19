"use client";

import { RefreshCw } from "lucide-react";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Vehicle, getVehicleDisplayName } from "@/lib/types";
import {
  type BlockedDatesListTab,
  type TuroSyncStatus,
  TURO_RUNBOOK_URL,
} from "./blocked-dates-types";

interface BlockedDatesFiltersProps {
  listTab: BlockedDatesListTab;
  onListTabChange: (tab: BlockedDatesListTab) => void;
  filterVehicleId: string;
  onFilterVehicleIdChange: (vehicleId: string) => void;
  vehicles: Vehicle[];
  filteredCount: number;
  upcomingTuroCount?: number;
  showPastTuroTrips: boolean;
  onShowPastTuroTripsChange: (show: boolean) => void;
  turoSyncStatus: TuroSyncStatus | null;
  lastTuroIngest: string | null;
  syncingStatus?: boolean;
  onRefreshSyncStatus?: () => void;
}

export function BlockedDatesFilters({
  listTab,
  onListTabChange,
  filterVehicleId,
  onFilterVehicleIdChange,
  vehicles,
  filteredCount,
  upcomingTuroCount = 0,
  showPastTuroTrips,
  onShowPastTuroTripsChange,
  turoSyncStatus,
  lastTuroIngest,
  syncingStatus,
  onRefreshSyncStatus,
}: BlockedDatesFiltersProps) {
  return (
    <>
      {turoSyncStatus && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-hairline bg-fill-subtle px-4 py-2 text-xs text-ink-muted">
          <span>
            Turo sync: {turoSyncStatus.active} active, {turoSyncStatus.cancelled} cancelled
            {typeof turoSyncStatus.activeMissingLocation === "number" &&
              turoSyncStatus.activeMissingLocation > 0 && (
                <span className="ml-2 text-amber-700">
                  ({turoSyncStatus.activeMissingLocation} missing pickup location — run location
                  backfill in Apps Script)
                </span>
              )}
            {!turoSyncStatus.hasCancelledAt && (
              <span className="ml-2 text-amber-700">(cancelled_at column missing)</span>
            )}
          </span>
          {lastTuroIngest && (
            <span>Last ingest: {new Date(lastTuroIngest).toLocaleString()}</span>
          )}
          {onRefreshSyncStatus && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={syncingStatus}
              onClick={onRefreshSyncStatus}
            >
              <RefreshCw className={`h-3 w-3 mr-1 ${syncingStatus ? "animate-spin" : ""}`} />
              Refresh status
            </Button>
          )}
          <a
            href={TURO_RUNBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto text-violet-700 hover:underline"
          >
            Turo runbook
          </a>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mb-4">
      <div className="flex rounded-lg border border-hairline overflow-hidden" role="group" aria-label="Show blocked dates">
        {(["all", "manual", "turo", "cancelled"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onListTabChange(tab)}
            aria-pressed={listTab === tab}
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              listTab === tab
                ? "bg-violet-600 text-white"
                : "bg-white text-ink-muted hover:bg-fill-subtle"
            }`}
          >
            {tab === "all"
              ? "All"
              : tab === "manual"
                ? "Manual blocks"
                : tab === "turo"
                  ? "Turo trips"
                  : "Cancelled"}
          </button>
        ))}
      </div>
      <Select
        value={filterVehicleId}
        onChange={(e) => onFilterVehicleIdChange(e.target.value)}
        aria-label="Filter blocked dates by vehicle"
        wrapperClassName="w-full sm:w-64"
        className="h-9"
      >
        <option value="">All Vehicles</option>
        {vehicles.map((v) => (
          <option key={v.id} value={v.id}>
            {getVehicleDisplayName(v)}
          </option>
        ))}
      </Select>
      <span className="text-xs text-ink-dim/75">
        {filteredCount} blocked range{filteredCount !== 1 ? "s" : ""}
        {listTab === "turo" && upcomingTuroCount > 0 && (
          <span className="text-ink-dim"> · {upcomingTuroCount} upcoming</span>
        )}
      </span>
      {listTab === "turo" && (
        <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
          <input
            type="checkbox"
            checked={showPastTuroTrips}
            onChange={(e) => onShowPastTuroTripsChange(e.target.checked)}
            className="rounded border-hairline-strong"
          />
          Show past trips
        </label>
      )}
    </div>
    </>
  );
}
