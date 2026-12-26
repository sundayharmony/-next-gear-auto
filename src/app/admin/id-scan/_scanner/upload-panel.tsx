"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { IdReview, SavedNote, type SavedId } from "./id-review";
import { runScan, type ScanOutcome } from "./run-scan";

/** Upload one person's ID (front, back or both) to update their profile or add them as a new client. */
export function UploadPanel({ onSaved }: { onSaved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [scan, setScan] = useState<ScanOutcome | null>(null);
  const [saved, setSaved] = useState<SavedId | null>(null);
  const [over, setOver] = useState(false);

  async function start(files: File[]) {
    setError("");
    setSaved(null);
    if (!files.length || step) return;
    if (files.length > 2) {
      setError("Choose one person at a time: the front of the ID, and the back if you have it.");
      return;
    }
    setScan(null);
    try {
      setScan(await runScan(files, setStep));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The ID could not be read. Try again.");
    } finally {
      setStep("");
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="space-y-4 rounded-2xl surface p-5" aria-label="Upload an ID">
      <div>
        <h2 className="text-base font-semibold text-ink">Upload an ID</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Choose the front and back together. The scanner straightens the card, reads it, and finds the client it
          belongs to. If nobody matches, you can add them as a new client.
        </p>
      </div>
      {!scan && (
        <label
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void start(Array.from(e.dataTransfer.files)); }}
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center focus-within:ring-2 focus-within:ring-violet-500 ${over ? "border-violet-600 bg-violet-500/10" : "border-hairline-strong"} ${step ? "pointer-events-none" : ""}`}
        >
          <input ref={input} type="file" accept="image/*" multiple className="sr-only" disabled={Boolean(step)} onChange={(e) => void start(Array.from(e.target.files ?? []))} />
          {step ? <Loader2 className="h-6 w-6 animate-spin text-violet-600" aria-hidden /> : <Upload className="h-6 w-6 text-violet-600" aria-hidden />}
          <span className="text-sm font-medium text-ink" role="status">{step || "Choose or drop ID photos"}</span>
          {!step && <span className="text-xs text-ink-dim">The back has a barcode, which gives the most exact details.</span>}
        </label>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && <SavedNote saved={saved} />}
      {scan && (
        <IdReview
          scan={scan}
          onDiscard={() => setScan(null)}
          onSaved={(s) => { setSaved(s); setScan(null); onSaved(); }}
        />
      )}
    </section>
  );
}
