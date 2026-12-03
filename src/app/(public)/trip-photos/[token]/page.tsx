"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { csrfFetch } from "@/lib/utils/csrf-fetch";

interface Slot { id: string; label: string; hint: string; required: boolean }
interface PhaseState { uploaded: string[]; missing: string[]; complete: boolean; waived: boolean; open: boolean }
interface Info {
  booking: { firstName: string; vehicleName: string; pickupDate: string; returnDate: string; status: string };
  slots: Slot[];
  phases: { before: PhaseState; after: PhaseState };
}
type Phase = "before" | "after";

/** Resize + re-encode to JPEG so any phone format (HEIC included) uploads small and safely. */
async function toJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.85),
  );
}

export default function TripPhotosPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token as string;
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<Phase>("before");
  const [busy, setBusy] = useState<string | null>(null);
  const [slotError, setSlotError] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/trip-photos?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) { setError(data.message || "This link is invalid or has expired."); return; }
      setInfo(data);
      return data as Info;
    } catch {
      setError("Could not load. Check your connection and try again.");
    }
  }, [token]);

  useEffect(() => {
    load().then((d) => {
      if (d && !d.phases.before.open && d.phases.after.open) setPhase("after");
      else if (d && d.phases.before.complete && d.phases.after.open) setPhase("after");
    });
  }, [load]);

  async function upload(slot: string, file: File) {
    setBusy(slot);
    setSlotError((e) => ({ ...e, [slot]: "" }));
    try {
      const jpeg = await toJpeg(file).catch(() => null);
      if (!jpeg) throw new Error("We couldn't read that photo. Please try another.");
      const fd = new FormData();
      fd.set("token", token);
      fd.set("phase", phase);
      fd.set("slot", slot);
      fd.set("file", new File([jpeg], `${slot}.jpg`, { type: "image/jpeg" }));
      const res = await csrfFetch("/api/trip-photos", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Upload failed. Please try again.");
      await load();
    } catch (e) {
      setSlotError((s) => ({ ...s, [slot]: e instanceof Error ? e.message : "Upload failed." }));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Shell><p className="text-center text-red-600">{error}</p><Contact /></Shell>;
  if (!info) return <Shell><p className="text-center text-gray-500">Loading…</p></Shell>;

  const state = info.phases[phase];
  const required = info.slots.filter((s) => s.required);
  const doneRequired = required.filter((s) => state.uploaded.includes(s.id)).length;

  return (
    <Shell>
      <h1 className="text-2xl font-bold text-gray-900">Hi {info.booking.firstName}, trip photos</h1>
      <p className="mt-1 text-sm text-gray-600">{info.booking.vehicleName}</p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {(["before", "after"] as Phase[]).map((p) => (
          <button key={p} type="button" onClick={() => setPhase(p)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold ${phase === p ? "border-violet-700 bg-violet-700 text-white" : "border-gray-300 bg-white text-gray-700"}`}>
            {p === "before" ? "Before trip (pickup)" : "After trip (return)"}
            {info.phases[p].complete ? " ✓" : ""}
          </button>
        ))}
      </div>

      {!state.open ? (
        <p className="mt-6 rounded-lg bg-gray-100 p-4 text-sm text-gray-700">
          {phase === "after" ? "Return photos open once your trip has started." : "Pickup photos are closed for this booking."}
        </p>
      ) : (
        <>
          <p className="mt-4 text-sm text-gray-700">
            {phase === "before"
              ? "Before you drive off, take a photo of each angle below. This protects you from being charged for damage that was already there."
              : "When you return the car, take the same photos so we can confirm its condition."}{" "}
            Photos are needed before {phase === "before" ? "we can hand over the keys" : "we can complete your return"}.
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-200">
            <div className="h-full bg-violet-700 transition-all" style={{ width: `${(doneRequired / required.length) * 100}%` }} />
          </div>
          <p className="mt-1 text-xs text-gray-500">{doneRequired} of {required.length} required photos</p>
          {state.complete && <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm font-medium text-green-800">All required photos received. Thank you!</p>}

          <ul className="mt-4 space-y-3">
            {info.slots.map((s) => {
              const done = state.uploaded.includes(s.id);
              return (
                <li key={s.id} className="rounded-lg border border-gray-200 bg-white p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">
                        {done ? "✓ " : ""}{s.label}{!s.required && <span className="ml-1 text-xs font-normal text-gray-400">optional</span>}
                      </p>
                      <p className="text-xs text-gray-500">{s.hint}</p>
                    </div>
                    <button type="button" disabled={busy !== null} onClick={() => inputs.current[s.id]?.click()}
                      className="shrink-0 rounded-lg bg-violet-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                      {busy === s.id ? "Uploading…" : done ? "Retake" : "Take photo"}
                    </button>
                    <input ref={(el) => { inputs.current[s.id] = el; }} type="file" accept="image/*" capture="environment" className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(s.id, f); }} />
                  </div>
                  {slotError[s.id] && <p className="mt-2 text-xs text-red-600">{slotError[s.id]}</p>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Contact />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto min-h-screen max-w-xl px-4 py-8">{children}</main>;
}

function Contact() {
  return <p className="mt-8 text-center text-xs text-gray-500">Need help? Call or text (551) 429-3472 or email contact@rentnextgearauto.com</p>;
}
