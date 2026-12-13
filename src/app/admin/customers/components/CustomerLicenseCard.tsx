"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { AlertTriangle, IdCard, Loader2 } from "lucide-react";
import { AdminCard, AdminSection } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { formatDateShort } from "@/lib/utils/date-helpers";
import {
  ageFromDob,
  formatCityStateZip,
  licenseNameMatches,
  licenseStatus,
  type CustomerLicenseSummary,
} from "@/lib/customers/license-summary";
import type { CustomerRow } from "../use-customers-data";
import { LicenseStatusBadge } from "./LicenseStatusBadge";
import { LicenseEditForm, licenseFormFrom, type LicenseFormValues } from "./LicenseEditForm";

const SOURCE_LABEL: Record<NonNullable<CustomerLicenseSummary["source"]>, string> = {
  front_scan: "read from the front photo",
  barcode: "read from the barcode",
  manual: "typed in by staff",
};

/**
 * Admin-only: everything saved from the customer's driver's license. The data comes from
 * customers.dob and customers.driver_license, filled in by the ID scan page, the booking license
 * reader, or by hand here.
 */
export function CustomerLicenseCard({
  customer,
  hasIdPhoto,
  canEdit,
  setCustomers,
}: {
  customer: CustomerRow;
  hasIdPhoto: boolean;
  canEdit: boolean;
  setCustomers: Dispatch<SetStateAction<CustomerRow[]>>;
}) {
  // Start from the list row (already loaded), then refresh from the server.
  const [license, setLicense] = useState<CustomerLicenseSummary | null | undefined>(customer.license);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const customerId = customer.id;

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await adminFetch(`/api/admin/id-scan?customerId=${encodeURIComponent(customerId)}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.error || "Could not load license details");
      setLicense(j.license ?? null);
      setCustomers((prev) => prev.map((c) => (c.id === customerId ? { ...c, license: j.license ?? null } : c)));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load license details");
      setLicense((prev) => (prev === undefined ? null : prev));
    }
  }, [customerId, setCustomers]);

  useEffect(() => {
    setEditing(false);
    setMessage(null);
    void load();
  }, [load]);

  async function save(values: LicenseFormValues) {
    setSaving(true);
    setMessage(null);
    try {
      const res = await adminFetch("/api/admin/id-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, source: "manual", ...values }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) {
        setMessage({ tone: "error", text: j.error || "Could not save license details." });
        return;
      }
      setEditing(false);
      const updated = j.agreementsUpdated ? ` ${j.agreementsUpdated} signed agreement${j.agreementsUpdated === 1 ? "" : "s"} reprinted.` : "";
      const failed = j.agreementsFailed ? ` ${j.agreementsFailed} could not be reprinted.` : "";
      setMessage({ tone: j.agreementsFailed ? "error" : "ok", text: `Saved.${updated}${failed}` });
      await load();
    } catch {
      setMessage({ tone: "error", text: "Network error. Nothing was saved." });
    } finally {
      setSaving(false);
    }
  }

  const status = licenseStatus(license, hasIdPhoto);
  const age = ageFromDob(license?.dob);
  const nameMismatch = license ? !licenseNameMatches(customer.name, license.nameOnLicense) : false;
  const cityStateZip = license ? formatCityStateZip(license) : null;

  const rows: [string, React.ReactNode][] = license
    ? [
        ["Name on license", license.nameOnLicense],
        ["License number", license.number ? <span className="font-mono">{license.number}</span> : null],
        ["Issuing state", license.issuingState],
        ["Expires", license.expires ? formatDateShort(license.expires) : null],
        [
          "Date of birth",
          license.dob ? (
            <>
              {formatDateShort(license.dob)}
              {age !== null ? (
                <span className={age < 25 ? "ml-1 font-medium text-amber-700" : "ml-1 text-gray-500"}>
                  (age {age}{age < 25 ? ", under 25" : ""})
                </span>
              ) : null}
            </>
          ) : null,
        ],
        [
          "Address",
          license.addressLine || cityStateZip ? (
            <>
              {license.addressLine ? <span className="block">{license.addressLine}</span> : null}
              {cityStateZip ? <span className="block">{cityStateZip}</span> : null}
            </>
          ) : null,
        ],
      ]
    : [];

  return (
    <AdminSection
      title="Driver's license"
      description="Admins only. Printed on rental agreements and reused for future bookings."
      actions={<LicenseStatusBadge status={status} showLicense />}
    >
      <AdminCard>
        {license === undefined ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading license details…
          </div>
        ) : editing ? (
          <LicenseEditForm
            initial={licenseFormFrom(license)}
            saving={saving}
            onSave={(v) => void save(v)}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <div className="space-y-3">
            {loadError ? <p className="text-sm text-red-600" role="alert">{loadError}</p> : null}
            {nameMismatch ? (
              <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                The name on the license does not match the profile name. Check before the next rental.
              </p>
            ) : null}
            {license ? (
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[140px_1fr]">
                {rows.map(([k, v]) => (
                  <div key={k} className="sm:contents">
                    <dt className="text-xs font-medium text-gray-500 sm:text-sm sm:font-normal">{k}</dt>
                    <dd className="break-words text-gray-900">{v || <span className="text-gray-400">Not saved</span>}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="flex items-center gap-2 text-sm text-gray-500">
                <IdCard className="h-4 w-4 shrink-0" aria-hidden />
                {hasIdPhoto
                  ? "There is an ID photo on file, but no details have been saved from it yet."
                  : "No license details or ID photo on file."}
              </p>
            )}
            {license?.confirmedAt ? (
              <p className="text-xs text-gray-500">
                Confirmed {formatDateShort(license.confirmedAt.slice(0, 10))}
                {license.source ? `, ${SOURCE_LABEL[license.source]}` : ""}
              </p>
            ) : null}
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => { setMessage(null); setEditing(true); }}>
                  {license ? "Edit details" : "Add details"}
                </Button>
                {hasIdPhoto && !license?.number ? (
                  <Button size="sm" variant="ghost" asChild>
                    <a href="/admin/id-scan">Read it from the photo</a>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
        {message ? (
          <p className={`mt-2 text-xs ${message.tone === "error" ? "text-red-600" : "text-green-700"}`} role="status">
            {message.text}
          </p>
        ) : null}
      </AdminCard>
    </AdminSection>
  );
}
