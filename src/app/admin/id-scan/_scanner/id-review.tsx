"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Loader2, UserPlus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { formatDateShort } from "@/lib/utils/date-helpers";
import type { ClientMatch, MatchClient } from "@/lib/customers/id-match";
import { correctWithZip } from "@/lib/license/zip-lookup";
import { sanityWarnings } from "@/lib/license/front-ocr";
import type { LicenseFields } from "@/lib/license/scan-id";
import type { ScanOutcome } from "./run-scan";

type Match = ClientMatch & { client: MatchClient & { expires?: string | null; profilePictureUrl?: string | null } };
const NEW = "new";

const FIELDS: { key: keyof LicenseFields; label: string; type?: string; max?: number }[] = [
  { key: "firstName", label: "First name", max: 50 }, { key: "middleName", label: "Middle name", max: 50 },
  { key: "lastName", label: "Last name", max: 50 }, { key: "dob", label: "Date of birth", type: "date" },
  { key: "licenseNumber", label: "License number", max: 30 }, { key: "licenseState", label: "Issuing state", max: 2 },
  { key: "expires", label: "Expires", type: "date" }, { key: "addressLine", label: "Street address", max: 120 },
  { key: "city", label: "City", max: 60 }, { key: "state", label: "State", max: 2 }, { key: "zip", label: "ZIP", max: 10 },
];

/** Object URL for a blob, released when the card goes away. */
function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export interface SavedId { customerId: string; name: string; created: boolean }

/**
 * Shows a scanned ID beside what was read, says which client it belongs to, and saves it. Nothing
 * reaches a profile until staff press the button.
 */
export function IdReview({
  scan,
  customer,
  onSaved,
  onDiscard,
}: {
  scan: ScanOutcome;
  /** Set when the photos came from this client's own profile, so there is nobody to look up. */
  customer?: { id: string; name: string };
  onSaved: (saved: SavedId) => void;
  onDiscard: () => void;
}) {
  const [fields, setFields] = useState(scan.fields);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [target, setTarget] = useState<string | null>(customer?.id ?? null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [usePortrait, setUsePortrait] = useState(true);
  const [looking, setLooking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const frontUrl = useBlobUrl(scan.front), backUrl = useBlobUrl(scan.back), portraitUrl = useBlobUrl(scan.portrait);

  const { firstName, lastName, dob, licenseNumber, licenseState } = fields;
  const customerId = customer?.id;
  useEffect(() => {
    let stale = false;
    setLooking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await adminFetch("/api/admin/id-intake/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ firstName, lastName, dob, licenseNumber, licenseState }),
        });
        const j = await res.json().catch(() => ({}));
        if (stale) return;
        if (!res.ok || !j.success) throw new Error(j.error || "Could not check existing clients");
        const found = j.matches as Match[];
        setMatches(found);
        if (!customerId) setTarget(j.pickedId ?? (found.length ? null : NEW));
      } catch (e) {
        if (!stale) setError(e instanceof Error ? e.message : "Could not check existing clients");
      } finally {
        if (!stale) setLooking(false);
      }
    }, 400);
    return () => { stale = true; clearTimeout(timer); };
  }, [firstName, lastName, dob, licenseNumber, licenseState, customerId]);

  const chosen = matches?.find((m) => m.client.id === target);
  const belongsToOther = customer ? matches?.find((m) => m.strength === "exact" && m.client.id !== customer.id) : undefined;
  const readName = [firstName, lastName].filter(Boolean).join(" ");
  const nameDiffers = Boolean(customer && readName && matches && !matches.some((m) => m.client.id === customer.id));
  const older = Boolean(chosen?.client.expires && fields.expires && fields.expires < chosen.client.expires.slice(0, 10));
  const warnings = useMemo(
    () => [...scan.warnings, ...sanityWarnings({ dob: fields.dob, expires: fields.expires, licenseNumber: fields.licenseNumber })],
    [scan.warnings, fields.dob, fields.expires, fields.licenseNumber],
  );

  function setField(key: keyof LicenseFields, value: string) {
    setFields((cur) => {
      const next = { ...cur, [key]: value };
      if (key === "zip" && /^\d{5}$/.test(value.trim())) {
        const { parts } = correctWithZip({ city: next.city || null, state: next.state || null, zip: value.trim() });
        next.state = parts.state ?? next.state;
        next.city = parts.city ?? next.city;
      }
      return next;
    });
  }

  async function save() {
    if (!target) return;
    setSaving(true);
    setError("");
    try {
      const form = new FormData();
      const creating = target === NEW;
      form.append("data", JSON.stringify({
        ...fields, source: scan.source,
        ...(creating ? { action: "create", email, phone, allowDuplicate: Boolean(matches?.length) } : { action: "update", customerId: target }),
      }));
      if (scan.front) form.append("front", scan.front, "front.jpg");
      if (scan.back) form.append("back", scan.back, "back.jpg");
      if (scan.portrait && usePortrait) form.append("portrait", scan.portrait, "portrait.jpg");
      const res = await adminFetch("/api/admin/id-intake", { method: "POST", body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.error || "Could not save. Nothing was changed.");
      onSaved({ customerId: j.customerId, created: Boolean(j.created), name: creating ? readName : (customer?.name ?? chosen?.client.name ?? readName) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Nothing was changed.");
      setSaving(false);
    }
  }

  const option = (id: string, title: string, detail: string, icon: React.ReactNode) => (
    <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${target === id ? "border-violet-600 bg-violet-500/10" : "border-hairline-strong"}`}>
      <input type="radio" className="mt-1 accent-violet-600" checked={target === id} onChange={() => setTarget(id)} />
      <span className="mt-0.5 text-ink-dim">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block break-words text-xs text-ink-dim">{detail}</span>
      </span>
    </label>
  );

  const buttonLabel = target === NEW ? `Add ${readName || "new client"}` : target ? `Update ${customer?.name ?? chosen?.client.name ?? "client"}` : "Choose who this is";

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {([[frontUrl, "Front"], [backUrl, "Back"]] as const).map(([url, label]) =>
          url ? (
            <figure key={label}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`${label} of the ID, straightened`} className="w-full rounded-lg border border-hairline" />
              <figcaption className="mt-1 text-xs text-ink-dim">{label}, straightened</figcaption>
            </figure>
          ) : null,
        )}
      </div>

      {warnings.map((w) => (
        <p key={w} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {w}
        </p>
      ))}
      {scan.source === "barcode" && (
        <p className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
          <Check className="h-3.5 w-3.5" aria-hidden /> Read from the barcode on the back.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {FIELDS.map((f) => (
          <Input
            key={f.key} label={f.label} type={f.type} maxLength={f.max} value={fields[f.key]}
            onChange={(e) => setField(f.key, e.target.value)}
            className={scan.unsure.includes(f.key) || (!fields[f.key] && f.key !== "middleName") ? "border-amber-400" : undefined}
          />
        ))}
      </div>

      {customer ? (
        <>
          {belongsToOther && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              This ID matches {belongsToOther.client.name}, not {customer.name}. Check the photo before saving.
            </p>
          )}
          {!belongsToOther && nameDiffers && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              The ID says {readName}, but this profile is {customer.name}. Check this is the right ID.
            </p>
          )}
        </>
      ) : (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-ink">Who is this?</legend>
          {looking && <p className="flex items-center gap-2 text-xs text-ink-dim"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Checking your clients…</p>}
          {matches?.map((m) =>
            option(
              m.client.id, `Update ${m.client.name || m.client.email || "this client"}`,
              [m.reason, m.client.email, m.client.expires ? `license on file expires ${formatDateShort(m.client.expires.slice(0, 10))}` : "no license details on file"].filter(Boolean).join(" · "),
              <UserRound className="h-4 w-4" aria-hidden />,
            ),
          )}
          {matches && option(NEW, "Add as a new client", matches.length ? "Only if none of the clients above is this person" : "No existing client matches this ID", <UserPlus className="h-4 w-4" aria-hidden />)}
          {target === NEW && (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} hint="Not printed on the ID. Used for bookings and sign-in." />
              <Input label="Phone (optional)" type="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          )}
          {older && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              The license already on file expires later than this one. This may be an old ID.
            </p>
          )}
        </fieldset>
      )}

      {portraitUrl && (
        <label className="flex cursor-pointer items-center gap-3 text-sm text-ink">
          <input type="checkbox" className="accent-violet-600" checked={usePortrait} onChange={(e) => setUsePortrait(e.target.checked)} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={portraitUrl} alt="Portrait from the ID" className="h-14 w-14 rounded-full object-cover" />
          Use as the profile picture
        </label>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void save()} disabled={saving || looking || !target || (!fields.licenseNumber && !fields.dob) || (target === NEW && !email.trim())}>
          {saving ? "Saving…" : buttonLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onDiscard} disabled={saving}>Cancel</Button>
      </div>
    </div>
  );
}

export function SavedNote({ saved }: { saved: SavedId }) {
  return (
    <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
      <Check className="h-4 w-4" aria-hidden />
      {saved.created ? `${saved.name} was added as a new client.` : `${saved.name}'s profile was updated.`}
      <Link href={`/admin/customers?highlight=${encodeURIComponent(saved.customerId)}`} className="font-medium underline">Open profile</Link>
    </p>
  );
}
