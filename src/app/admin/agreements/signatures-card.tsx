"use client";

import React, { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { AdminCard } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SignaturePad } from "@/components/signature-pad";
import { useConfirm } from "@/components/staff/confirm-dialog";

type Kind = "business" | "owner";
interface SavedSigner { kind: Kind; name: string; image: string | null }

const COPY: Record<Kind, { title: string; help: string }> = {
  business: {
    title: "Next Gear Auto LLC",
    help: "Signs the court plea form when the ticket is addressed to Next Gear Auto, and countersigns rental agreements in dispute packets.",
  },
  owner: {
    title: "Personal signature",
    help: "Signs the court plea form when the ticket notice is addressed to you personally instead of the company.",
  },
};

function SignerEditor({ signer, onSaved }: { signer: SavedSigner; onSaved: () => void }) {
  const confirmAction = useConfirm();
  const [drawn, setDrawn] = useState<string | null>(null);
  const [name, setName] = useState(signer.name);
  const [padKey, setPadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const copy = COPY[signer.kind];

  const save = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch("/api/admin/signatures", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: signer.kind, ...body }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || "Could not save");
      setMessage({ ok: true, text: done });
      setDrawn(null);
      setPadKey((k) => k + 1);
      onSaved();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirmAction({
      title: `Remove the ${copy.title} signature?`,
      description: "Packets will use a typed signature until a new one is drawn.",
      tone: "danger",
      confirmLabel: "Remove",
    });
    if (ok) await save({ image: null }, "Signature removed.");
  };

  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <h3 className="text-sm font-semibold text-gray-900">{copy.title}</h3>
      <p className="mt-1 text-xs text-gray-600">{copy.help}</p>
      {signer.kind === "owner" && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <Input
              id="owner-signer-name"
              label="Your name as printed on tickets"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !name.trim() || name.trim() === signer.name}
            onClick={() => save({ name }, "Name saved.")}
          >
            Save name
          </Button>
        </div>
      )}
      <div className="mt-3">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Saved signature</p>
        {signer.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signer.image} alt={`${copy.title} signature`} className="h-16 rounded-lg border border-gray-200 bg-white px-2" />
        ) : (
          <p className="text-sm text-gray-500">None yet. Packets use &quot;{signer.name}&quot; as a typed signature.</p>
        )}
      </div>
      <div className="mt-3">
        <SignaturePad key={padKey} label="Draw a new signature" onSignatureChange={setDrawn} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" disabled={busy || !drawn} loading={busy} onClick={() => save({ image: drawn }, "Signature saved.")}>
          Save signature
        </Button>
        {signer.image && (
          <Button type="button" variant="outline" disabled={busy} onClick={remove}>
            Remove
          </Button>
        )}
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-2 text-sm ${message.ok ? "text-green-700" : "text-red-700"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SignaturesCard() {
  const [signers, setSigners] = useState<SavedSigner[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/signatures");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || "Could not load signatures");
      setSigners(data.signers);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load signatures");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminCard>
      <h2 className="text-base font-semibold text-gray-900">Signatures</h2>
      <p className="mt-1 text-sm text-gray-600">
        Draw each signature once with a mouse or finger. Dispute packets then sign and date the court plea form and
        countersign the rental agreement automatically.
      </p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!signers && !error && <p className="mt-3 text-sm text-gray-500">Loading…</p>}
      <div className="mt-4 grid gap-4">
        {signers?.map((s) => (
          <SignerEditor key={`${s.kind}-${s.name}-${s.image?.length ?? 0}`} signer={s} onSaved={load} />
        ))}
      </div>
    </AdminCard>
  );
}
