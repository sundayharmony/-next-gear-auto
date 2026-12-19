"use client";

import React, { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Mail, Trash2 } from "lucide-react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { DocumentLineItemsEditor } from "@/components/admin/document-line-items-editor";
import { fmt, parseDraftLines, type DraftLine, type InvoiceDetail } from "./invoice-types";
import { useConfirm } from "@/components/staff/confirm-dialog";

type InvoiceSendModuleProps = {
  detail: InvoiceDetail;
  drafts: DraftLine[];
  setDrafts: React.Dispatch<React.SetStateAction<DraftLine[]>>;
  dueDate: string;
  setDueDate: (value: string) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onRefreshList: () => void;
  onReloadDetail: (invoiceId: string) => void;
  onDeleted: () => void;
};

export function InvoiceSendModule({
  detail,
  drafts,
  setDrafts,
  dueDate,
  setDueDate,
  onSuccess,
  onError,
  onRefreshList,
  onReloadDetail,
  onDeleted,
}: InvoiceSendModuleProps) {
  const confirmAction = useConfirm();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleSaveAndResend = async () => {
    if (saving) return;
    const additionalItems = parseDraftLines(drafts);
    const invalid = drafts.some((d) => {
      const hasTitle = d.title.trim().length > 0;
      const hasPrice = String(d.unitPrice).trim().length > 0;
      return (hasTitle && !hasPrice) || (!hasTitle && hasPrice);
    });
    if (invalid) {
      onError("Each line needs a title and price, or leave the row empty.");
      return;
    }
    if (!dueDate) {
      onError("Please select a due date.");
      return;
    }

    setSaving(true);
    try {
      const patchRes = await adminFetch(`/api/admin/invoices/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          additionalLineItems: additionalItems,
          dueDate,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok || !patchData.success) {
        onError(patchData.message || "Failed to save invoice");
        return;
      }

      const sendRes = await adminFetch(`/api/admin/invoices/${detail.id}/send`, {
        method: "POST",
      });
      const sendData = await sendRes.json();
      if (sendRes.ok && sendData.success) {
        onSuccess(sendData.message || "Invoice saved and sent");
        onRefreshList();
        onReloadDetail(detail.id);
      } else {
        onError(sendData.message || "Saved but failed to send email");
      }
    } catch {
      onError("Network error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    const label = detail.customer_name || detail.booking_id;
    if (
      !(await confirmAction({
        title: `Delete invoice for ${label}?`,
        description: "This removes the invoice record only — the booking is not changed. You can send a new invoice from the booking later.",
        tone: "danger",
      }))
    ) {
      return;
    }

    setDeleting(true);
    try {
      const res = await adminFetch(`/api/admin/invoices/${detail.id}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok && data.success) {
        onSuccess(data.message || "Invoice deleted");
        onDeleted();
        const params = new URLSearchParams(searchParams.toString());
        params.delete("invoice");
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname);
        onRefreshList();
      } else {
        onError(data.message || "Failed to delete invoice");
      }
    } catch {
      onError("Network error — could not delete invoice");
    } finally {
      setDeleting(false);
    }
  };

  const addTripBalanceLine = () => {
    const amount = Math.round(Number(detail.liveBalance) * 100) / 100;
    if (!(amount > 0)) {
      onError("This trip has no outstanding balance to add.");
      return;
    }
    setDrafts((prev) => {
      const next = [...prev];
      const emptyIdx = next.findIndex((d) => !d.title.trim() && !(Number(d.unitPrice) > 0));
      const line = {
        title: "Outstanding trip balance",
        description: "",
        unitPrice: amount,
        quantity: 1,
        isCredit: false as const,
      };
      if (emptyIdx >= 0) {
        next[emptyIdx] = { ...next[emptyIdx], ...line };
      } else {
        next.push({ id: crypto.randomUUID(), ...line });
      }
      return next;
    });
  };

  return (
    <>
      <div>
        <label className="text-xs font-medium text-ink-muted">Due date</label>
        <DatePicker value={dueDate} onChange={setDueDate} className="mt-1" />
      </div>

      <p className="text-xs text-ink-dim">
        Only the lines below are billed. Trip balance is not added automatically.
      </p>

      <DocumentLineItemsEditor drafts={drafts} onChange={setDrafts} showCreditToggle />

      {detail.liveBalance > 0 && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={addTripBalanceLine}
          disabled={saving || deleting}
        >
          Add outstanding trip balance ({fmt(detail.liveBalance)})
        </Button>
      )}

      <Button className="w-full" onClick={handleSaveAndResend} disabled={saving || deleting}>
        {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Mail className="h-4 w-4 mr-2" />}
        Save &amp; re-send
      </Button>

      <Button
        type="button"
        variant="danger"
        className="w-full"
        onClick={handleDelete}
        disabled={saving || deleting}
      >
        {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Trash2 className="h-4 w-4 mr-2" />}
        Delete invoice
      </Button>
    </>
  );
}
