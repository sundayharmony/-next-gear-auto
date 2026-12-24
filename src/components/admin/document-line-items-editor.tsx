"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  lineItemAmount,
  MAX_DOCUMENT_LINE_ITEMS,
  type DocumentLineItem,
} from "@/lib/documents/document-line-items";

export type DocumentLineItemDraft = DocumentLineItem & { id: string };

export function emptyDocumentLineDraft(): DocumentLineItemDraft {
  return {
    id: crypto.randomUUID(),
    title: "",
    description: "",
    unitPrice: 0,
    quantity: 1,
  };
}

export function draftsFromLineItems(items: DocumentLineItem[]): DocumentLineItemDraft[] {
  if (!items.length) return [emptyDocumentLineDraft()];
  return items.map((item) => ({
    id: crypto.randomUUID(),
    title: item.title,
    description: item.description ?? "",
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    isCredit: item.isCredit,
  }));
}

export function draftsToLineItems(drafts: DocumentLineItemDraft[]): DocumentLineItem[] {
  return drafts
    .filter((d) => d.title.trim())
    .map((d) => ({
      title: d.title.trim(),
      description: d.description?.trim() || undefined,
      unitPrice: Number(d.unitPrice) || 0,
      quantity: Number(d.quantity) || 1,
      isCredit: d.isCredit || undefined,
    }));
}

/** Number box that can be blank or hold a half-typed value ("0.") while the draft stores a number. */
function LineNumberInput({
  value,
  onValueChange,
  ...props
}: {
  value: number;
  onValueChange: (value: number) => void;
  "aria-label": string;
  placeholder: string;
  min: number;
  step: string;
  className?: string;
}) {
  const [text, setText] = useState(value ? String(value) : "");
  const shown = Number(text) === value ? text : String(value);
  return (
    <Input
      type="number"
      inputMode="decimal"
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        onValueChange(Number(e.target.value));
      }}
      {...props}
    />
  );
}

type DocumentLineItemsEditorProps = {
  drafts: DocumentLineItemDraft[];
  onChange: (drafts: DocumentLineItemDraft[]) => void;
  showCreditToggle?: boolean;
  /** Keep the stacked layout at every width, for narrow containers such as side panels. */
  stacked?: boolean;
};

export function DocumentLineItemsEditor({
  drafts,
  onChange,
  showCreditToggle = false,
  stacked = false,
}: DocumentLineItemsEditorProps) {
  const addLine = () => {
    if (drafts.length >= MAX_DOCUMENT_LINE_ITEMS) return;
    onChange([...drafts, emptyDocumentLineDraft()]);
  };

  const removeLine = (id: string) => {
    onChange(drafts.length <= 1 ? [emptyDocumentLineDraft()] : drafts.filter((d) => d.id !== id));
  };

  const updateLine = (id: string, patch: Partial<DocumentLineItemDraft>) => {
    onChange(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-dim">Line items</span>
        <Button type="button" variant="outline" size="sm" onClick={addLine}>
          <Plus className="h-3 w-3 mr-1" />
          Add line
        </Button>
      </div>

      {/* QuickBooks-style row layout on laptop+ */}
      <div className={stacked ? "hidden" : "hidden lg:block overflow-x-auto border border-hairline rounded-lg"}>
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="bg-fill-subtle text-left text-xs font-semibold uppercase text-ink-dim border-b border-hairline">
              <th className="px-3 py-2 w-[18%]">Title</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2 w-[12%]">Rate</th>
              <th className="px-3 py-2 w-[8%]">Qty</th>
              <th className="px-3 py-2 w-[12%] text-right">Amount</th>
              {showCreditToggle ? <th className="px-3 py-2 w-[10%]">Credit</th> : null}
              <th className="px-2 py-2 w-10" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {drafts.map((d, lineIdx) => {
              const amount = lineItemAmount({
                title: d.title,
                unitPrice: Number(d.unitPrice) || 0,
                quantity: Number(d.quantity) || 1,
                isCredit: d.isCredit,
              });
              return (
                <tr key={d.id} className="border-b border-hairline last:border-0 align-top">
                  <td className="px-2 py-2">
                    <Input
                      aria-label={`Item name, line ${lineIdx + 1}`}
                      placeholder="Item name"
                      value={d.title}
                      onChange={(e) => updateLine(d.id, { title: e.target.value })}
                      className="text-sm h-9"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <Input
                      aria-label={`Description, line ${lineIdx + 1}`}
                      placeholder="Description"
                      value={d.description ?? ""}
                      onChange={(e) => updateLine(d.id, { description: e.target.value })}
                      className="text-sm h-9"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <LineNumberInput
                      aria-label={`Rate, line ${lineIdx + 1}`}
                      placeholder="0.00"
                      min={0}
                      step="0.01"
                      value={d.unitPrice}
                      onValueChange={(unitPrice) => updateLine(d.id, { unitPrice })}
                      className="text-sm h-9"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <LineNumberInput
                      aria-label={`Quantity, line ${lineIdx + 1}`}
                      placeholder="1"
                      min={1}
                      step="1"
                      value={d.quantity}
                      onValueChange={(quantity) => updateLine(d.id, { quantity })}
                      className="text-sm h-9"
                    />
                  </td>
                  <td className="px-2 py-2 text-right font-medium text-ink pt-3">
                    ${amount.toFixed(2)}
                  </td>
                  {showCreditToggle ? (
                    <td className="px-2 py-2 text-center pt-3">
                      <input
                        type="checkbox"
                        checked={!!d.isCredit}
                        onChange={(e) => updateLine(d.id, { isCredit: e.target.checked })}
                        aria-label={`Credit line, line ${lineIdx + 1}`}
                      />
                    </td>
                  ) : null}
                  <td className="px-1 py-2">
                    <button
                      type="button"
                      onClick={() => removeLine(d.id)}
                      className="p-2 text-ink-dim hover:text-red-600"
                      aria-label={`Remove line, line ${lineIdx + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Stacked layout for phone / tablet */}
      <div className={stacked ? "space-y-3" : "lg:hidden space-y-3 max-h-96 overflow-y-auto"}>
        {drafts.map((d, lineIdx) => {
          const lineTotal = lineItemAmount({
            title: d.title,
            unitPrice: Number(d.unitPrice) || 0,
            quantity: Number(d.quantity) || 1,
            isCredit: d.isCredit,
          });
          return (
            <div key={d.id} className="rounded-lg border border-hairline p-3 space-y-2 bg-fill-subtle">
              <div className="flex gap-2 items-start">
                <Input
                  aria-label={`Item name, line ${lineIdx + 1}`}
                  placeholder="Title"
                  value={d.title}
                  onChange={(e) => updateLine(d.id, { title: e.target.value })}
                  className="flex-1 text-sm"
                />
                <button
                  type="button"
                  onClick={() => removeLine(d.id)}
                  className="p-2 text-ink-dim hover:text-red-600 shrink-0"
                  aria-label={`Remove line, line ${lineIdx + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <Input
                aria-label={`Description, line ${lineIdx + 1}`}
                placeholder="Description (optional)"
                value={d.description ?? ""}
                onChange={(e) => updateLine(d.id, { description: e.target.value })}
                className="text-sm"
              />
              <div className="grid grid-cols-3 gap-2 items-end">
                <div>
                  <label className="text-[10px] font-medium text-ink-dim uppercase">Rate</label>
                  <LineNumberInput
                    aria-label={`Rate, line ${lineIdx + 1}`}
                    placeholder="0.00"
                    min={0}
                    step="0.01"
                    value={d.unitPrice}
                    onValueChange={(unitPrice) => updateLine(d.id, { unitPrice })}
                    className="text-sm"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-ink-dim uppercase">Qty</label>
                  <LineNumberInput
                    aria-label={`Quantity, line ${lineIdx + 1}`}
                    placeholder="1"
                    min={1}
                    step="1"
                    value={d.quantity}
                    onValueChange={(quantity) => updateLine(d.id, { quantity })}
                    className="text-sm"
                  />
                </div>
                <p className="text-sm font-medium text-ink-muted pb-2 text-right">${lineTotal.toFixed(2)}</p>
              </div>
              {showCreditToggle ? (
                <label className="flex items-center gap-2 text-xs text-ink-muted">
                  <input
                    type="checkbox"
                    checked={!!d.isCredit}
                    onChange={(e) => updateLine(d.id, { isCredit: e.target.checked })}
                  />
                  Credit (subtract from total)
                </label>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
