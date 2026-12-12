"use client";

import { useCallback, useEffect, useState } from "react";
import { IdCard, Loader2 } from "lucide-react";
import { AdminCard, AdminSection } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/utils/admin-fetch";

interface Identity {
  dob: string | null;
  licenseNumber: string | null;
  licenseState: string | null;
  licenseExpires: string | null;
  addressLine: string | null;
  cityStateZip: string | null;
}
interface Form { licenseNumber: string; licenseState: string; dob: string; expires: string; addressLine: string; city: string; state: string; zip: string }

const FIELDS: [keyof Form, string][] = [
  ["licenseNumber", "License #"], ["licenseState", "License state"], ["dob", "Date of birth (YYYY-MM-DD)"], ["expires", "Expires (YYYY-MM-DD)"],
  ["addressLine", "Street"], ["city", "City"], ["state", "State"], ["zip", "ZIP"],
];

/** Parse "City, ST 12345" back into parts for editing. */
function splitCityStateZip(v: string | null): { city: string; state: string; zip: string } {
  const text = (v || "").trim();
  const m = text.match(/^(.*?)(?:,\s*|\s+)([A-Za-z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/) || text.match(/^()([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!m) return { city: text.replace(/,$/, ""), state: "", zip: "" };
  return { city: (m[1] || "").trim(), state: m[2] || "", zip: m[3] || "" };
}

export function CustomerLicenseCard({ customerId, canEdit }: { customerId: string; canEdit: boolean }) {
  const [identity, setIdentity] = useState<Identity | null | undefined>(undefined);
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await adminFetch(`/api/admin/id-scan?customerId=${encodeURIComponent(customerId)}`);
      const j = await res.json();
      if (j.success) { setIdentity(j.identity); setConfirmedAt(j.confirmedAt); } else setIdentity(null);
    } catch { setIdentity(null); }
  }, [customerId]);
  useEffect(() => { setIdentity(undefined); setEditing(false); setMsg(""); void load(); }, [load]);

  function startEdit() {
    const csz = splitCityStateZip(identity?.cityStateZip ?? null);
    setForm({
      licenseNumber: identity?.licenseNumber ?? "", licenseState: identity?.licenseState ?? "", dob: identity?.dob ?? "",
      expires: identity?.licenseExpires ?? "", addressLine: identity?.addressLine ?? "", ...csz,
    });
    setEditing(true);
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setMsg("");
    const res = await adminFetch("/api/admin/id-scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId, source: "manual", ...form }) });
    const j = await res.json().catch(() => ({}));
    if (j.success) {
      setEditing(false);
      setMsg(j.agreementsUpdated ? `Saved. ${j.agreementsUpdated} signed agreement(s) updated.` : "Saved.");
      await load();
    } else setMsg(j.error || "Could not save");
    setBusy(false);
  }

  const rows: [string, string | null][] = identity
    ? [["License #", identity.licenseNumber], ["License state", identity.licenseState], ["Date of birth", identity.dob], ["Expires", identity.licenseExpires], ["Address", [identity.addressLine, identity.cityStateZip].filter(Boolean).join(", ") || null]]
    : [];

  return (
    <AdminSection title="Driver's license details" description="Printed on every rental agreement and reused for future bookings">
      <AdminCard>
        {identity === undefined ? (
          <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
        ) : editing && form ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {FIELDS.map(([key, label]) => (
                <label key={key} className="text-xs text-gray-600">
                  {label}
                  <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
                </label>
              ))}
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save and update agreements"}</Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {identity && rows.some(([, v]) => v) ? (
              <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-sm">
                {rows.map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-gray-500">{k}</dt><dd className="text-gray-900">{v || <span className="text-gray-400">Not on file</span>}</dd></div>
                ))}
              </dl>
            ) : (
              <p className="flex items-center gap-2 text-sm text-gray-500"><IdCard className="h-4 w-4" />No license details saved yet.</p>
            )}
            {confirmedAt && <p className="text-xs text-gray-400">Confirmed {new Date(confirmedAt).toLocaleDateString()}</p>}
            {canEdit && <Button size="sm" variant="outline" onClick={startEdit}>{identity && rows.some(([, v]) => v) ? "Edit details" : "Add details"}</Button>}
          </div>
        )}
        {msg && <p className="mt-2 text-xs text-gray-600">{msg}</p>}
      </AdminCard>
    </AdminSection>
  );
}
