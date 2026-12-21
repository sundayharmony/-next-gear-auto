import {
  sumDocumentLineItems,
  validateDocumentLineItems,
  type DocumentLineItem,
} from "@/lib/documents/document-line-items";

/** Records saved before line items existed open as one line carrying their full cost. */
export function lineItemsForEditing(record: {
  title: string;
  cost: number | null;
  lineItems: DocumentLineItem[];
}): DocumentLineItem[] {
  if (record.lineItems.length > 0) return record.lineItems;
  if (record.cost === null) return [];
  return [{ title: record.title.trim().slice(0, 120) || "Maintenance", unitPrice: record.cost, quantity: 1 }];
}

/** Turns the edited lines into what gets saved. Untouched blank lines are ignored. */
export function resolveMaintenanceCost(
  lines: DocumentLineItem[]
): { ok: true; lineItems: DocumentLineItem[]; cost: number | null } | { ok: false; message: string } {
  const filled = lines
    .filter((l) => l.title.trim() || l.description?.trim() || Number(l.unitPrice))
    .map(({ title, description, unitPrice, quantity }) => ({
      title,
      description,
      unitPrice,
      quantity: Number(quantity) || 1,
    }));
  const parsed = validateDocumentLineItems(filled);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    lineItems: parsed.items,
    cost: parsed.items.length > 0 ? sumDocumentLineItems(parsed.items) : null,
  };
}
