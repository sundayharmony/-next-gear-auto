"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { StaffCenterModal } from "@/components/staff/staff-overlay";
import { getStaffVehicleDetailsHref } from "@/lib/admin/staff-vehicle-links";
import { getVehicleDisplayName, type Vehicle } from "@/lib/types";
import { getLocalYmd } from "@/lib/utils/date-helpers";

interface MarkSoldDialogProps {
  vehicle: Vehicle;
  onClose: () => void;
  /** Resolves to an error message, or null when saved. */
  onConfirm: (vehicle: Vehicle, sale: { date: string; salePrice?: number }) => Promise<string | null>;
}

export function MarkSoldDialog({ vehicle, onClose, onConfirm }: MarkSoldDialogProps) {
  const pathname = usePathname();
  const [date, setDate] = useState(() => getLocalYmd(new Date()));
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const salePrice = price.trim() ? Number(price) : undefined;
    if (!date) return setError("Choose the sale date.");
    if (salePrice !== undefined && (!Number.isFinite(salePrice) || salePrice <= 0)) {
      return setError("Sale price must be more than 0, or leave it blank.");
    }
    setSaving(true);
    setError(null);
    const message = await onConfirm(vehicle, { date, salePrice });
    setSaving(false);
    if (message) setError(message);
    else onClose();
  };

  return (
    <StaffCenterModal onClose={onClose} ariaLabel="Mark vehicle as sold" className="max-w-md overflow-y-auto p-6 lg:pb-6">
      <h2 className="text-lg font-semibold text-ink">Mark {getVehicleDisplayName(vehicle)} as sold</h2>
      <p className="mt-2 text-sm text-ink-muted">
        It comes off the website and moves to Not in Service. Its bookings, expenses and earnings stay in your
        finances, and loan payments stop counting after the sale date.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <span className="text-sm font-medium text-ink-muted">Sale date</span>
          <DatePicker value={date} onChange={setDate} className="mt-1" />
        </div>
        <div>
          <label htmlFor="mark-sold-price" className="text-sm font-medium text-ink-muted">
            Sale price (optional)
          </label>
          <Input
            id="mark-sold-price"
            type="number"
            min="0.01"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="mt-1"
          />
        </div>
        <p className="text-sm text-ink-dim">
          Need a bill of sale?{" "}
          <Link href={getStaffVehicleDetailsHref(vehicle.id, pathname)} className="text-violet-ink underline">
            Use Sell vehicle on its page
          </Link>
          .
        </p>
        {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Mark as sold
          </Button>
        </div>
      </form>
    </StaffCenterModal>
  );
}
