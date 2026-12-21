import {
  emptyDocumentLineDraft,
  type DocumentLineItemDraft,
} from "@/components/admin/document-line-items-editor";
import type { DocumentLineItem } from "@/lib/documents/document-line-items";

export interface MaintenanceRecord {
  id: string;
  vehicleId: string;
  vehicleName?: string;
  title: string;
  description: string;
  status: "pending" | "in-progress" | "completed";
  /** Total of `lineItems` when there are any; older records only have this figure. */
  cost: number | null;
  lineItems: DocumentLineItem[];
  photoUrls: string[];
  startedDate: string;
  completedDate: string;
  notes: string;
  createdAt: string;
}

/** The form edits cost as line drafts; `cost` and `lineItems` are derived from them on save. */
export interface FormState extends Omit<MaintenanceRecord, "id" | "createdAt" | "cost" | "lineItems"> {
  lineDrafts: DocumentLineItemDraft[];
}

export const emptyRecord: FormState = {
  vehicleId: "",
  vehicleName: "",
  title: "",
  description: "",
  status: "pending",
  lineDrafts: [emptyDocumentLineDraft()],
  photoUrls: [],
  startedDate: "",
  completedDate: "",
  notes: "",
};
