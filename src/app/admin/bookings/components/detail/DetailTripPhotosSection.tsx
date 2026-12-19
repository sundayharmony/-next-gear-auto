"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Copy, Mail, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { TRIP_PHOTO_SLOTS, slotLabel, type TripPhase } from "@/lib/trip-photos/slots";
import type { BookingDetailContext } from "./booking-detail-context";
import { Select } from "@/components/ui/select";

interface PhaseStatus { uploaded: string[]; missing: string[]; complete: boolean; waived: boolean }
interface Photo { phase: TripPhase; slot: string; url: string | null; uploadedBy: string }
interface Data { status: { before: PhaseStatus; after: PhaseStatus }; photos: Photo[]; link: string | null }

export function DetailTripPhotosSection({ ctx }: { ctx: BookingDetailContext }) {
  const bookingId = ctx.booking.id;
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef<{ phase: TripPhase; slot: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch(`/api/admin/trip-photos?booking_id=${encodeURIComponent(bookingId)}`);
      const j = await res.json();
      if (j.success) setData(j);
    } catch { /* leave panel empty */ }
  }, [bookingId]);
  useEffect(() => { void load(); }, [load]);

  async function waive(phase: TripPhase, waived: boolean) {
    setBusy(true);
    await adminFetch("/api/admin/trip-photos", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, phase, waived }) });
    await load();
    setBusy(false);
  }
  async function email(phase: TripPhase) {
    setBusy(true);
    const res = await adminFetch("/api/admin/trip-photos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, phase }) });
    const j = await res.json().catch(() => ({}));
    setMsg(j.success ? "Link emailed to the renter." : j.message || "Could not send.");
    setBusy(false);
  }
  async function copy() {
    if (!data?.link) return;
    try { await navigator.clipboard.writeText(data.link); setMsg("Link copied. Paste it into a text message."); } catch { setMsg(data.link); }
  }
  async function staffUpload(file: File) {
    const t = target.current;
    if (!t) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("bookingId", bookingId); fd.set("phase", t.phase); fd.set("slot", t.slot); fd.set("file", file);
    const res = await adminFetch("/api/admin/trip-photos", { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    setMsg(j.success ? "Photo saved." : j.message || "Upload failed.");
    await load();
    setBusy(false);
  }

  const phases: { id: TripPhase; title: string }[] = [{ id: "before", title: "Check-in (before trip)" }, { id: "after", title: "Check-out (after trip)" }];
  return (
    <div className="space-y-3 border-t border-hairline pt-4">
      <h3 className="text-sm font-semibold flex items-center gap-2"><Camera className="w-4 h-4" />Trip photos</h3>
      {!data ? <p className="text-xs text-ink-dim">Loading…</p> : (
        <>
          {phases.map(({ id, title }) => {
            const st = data.status[id];
            const photos = data.photos.filter((p) => p.phase === id);
            return (
              <div key={id} className="rounded-lg border border-hairline p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{title}</p>
                  <span className={`text-xs font-semibold ${st.complete ? "text-green-700" : st.waived ? "text-amber-700" : "text-red-700"}`}>
                    {st.complete ? "Complete" : st.waived ? "Waived" : `${st.missing.length} required missing`}
                  </span>
                </div>
                {photos.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {photos.map((p) => p.url && (
                      <a key={p.slot} href={p.url} target="_blank" rel="noopener noreferrer" className="block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={slotLabel(p.slot)} className="h-16 w-full rounded object-cover" loading="lazy" />
                        <span className="block truncate text-[10px] text-ink-dim">{slotLabel(p.slot)}</span>
                      </a>
                    ))}
                  </div>
                )}
                {st.missing.length > 0 && (
                  <p className="text-xs text-ink-dim">Missing: {st.missing.map(slotLabel).join(", ")}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => email(id)}><Mail className="w-3 h-3 mr-1" />Email link</Button>
                  <Button size="sm" variant="outline" disabled={busy || !data.link} onClick={copy}><Copy className="w-3 h-3 mr-1" />Copy link</Button>
                  <Select wrapperClassName="w-auto" className="h-8 rounded-lg bg-white py-1 pl-2.5 pr-8 text-xs" disabled={busy} value="" onChange={(e) => { if (e.target.value) { target.current = { phase: id, slot: e.target.value }; fileRef.current?.click(); } }}>
                    <option value="">Upload for renter…</option>
                    {TRIP_PHOTO_SLOTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </Select>
                  {!st.complete && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => waive(id, !st.waived)}>
                      {st.waived ? "Require photos again" : "Waive requirement"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void staffUpload(f); }} />
          {busy && <Loader2 className="w-4 h-4 animate-spin text-ink-dim/75" />}
          {msg && <p className="text-xs text-ink-muted">{msg}</p>}
        </>
      )}
    </div>
  );
}
