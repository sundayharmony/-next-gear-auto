"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CustomerLicenseSummary } from "@/lib/customers/license-summary";

export interface LicenseFormValues {
  nameOnLicense: string;
  licenseNumber: string;
  licenseState: string;
  dob: string;
  expires: string;
  addressLine: string;
  city: string;
  state: string;
  zip: string;
}

export function licenseFormFrom(s: CustomerLicenseSummary | null): LicenseFormValues {
  return {
    nameOnLicense: s?.nameOnLicense ?? "",
    licenseNumber: s?.number ?? "",
    licenseState: s?.issuingState ?? "",
    dob: s?.dob ?? "",
    expires: s?.expires ?? "",
    addressLine: s?.addressLine ?? "",
    city: s?.city ?? "",
    state: s?.addressState ?? "",
    zip: s?.zip ?? "",
  };
}

const FIELDS: { key: keyof LicenseFormValues; label: string; type?: string; wide?: boolean; maxLength?: number }[] = [
  { key: "nameOnLicense", label: "Name on license", wide: true, maxLength: 100 },
  { key: "licenseNumber", label: "License number", maxLength: 30 },
  { key: "licenseState", label: "Issuing state", maxLength: 2 },
  { key: "dob", label: "Date of birth", type: "date" },
  { key: "expires", label: "Expires", type: "date" },
  { key: "addressLine", label: "Street address", wide: true, maxLength: 120 },
  { key: "city", label: "City", maxLength: 60 },
  { key: "state", label: "State", maxLength: 2 },
  { key: "zip", label: "ZIP", maxLength: 10 },
];

export function LicenseEditForm({
  initial,
  saving,
  onSave,
  onCancel,
}: {
  initial: LicenseFormValues;
  saving: boolean;
  onSave: (values: LicenseFormValues) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const canSave = Boolean(form.licenseNumber.trim() || form.dob.trim());

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave(form);
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className={f.wide ? "sm:col-span-2" : undefined}>
            <Input
              id={`license-${f.key}`}
              label={f.label}
              type={f.type ?? "text"}
              value={form[f.key]}
              maxLength={f.maxLength}
              autoComplete="off"
              onChange={(e) => {
                const v = f.key === "licenseState" || f.key === "state" ? e.target.value.toUpperCase() : e.target.value;
                setForm((prev) => ({ ...prev, [f.key]: v }));
              }}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-gray-500">Enter at least a license number or date of birth. Signed agreements are reprinted with these details.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={saving || !canSave}>
          {saving ? "Saving…" : "Save and update agreements"}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
