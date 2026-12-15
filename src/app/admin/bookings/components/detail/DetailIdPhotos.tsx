"use client";

import React from "react";
import { FileText, Upload } from "lucide-react";
import { isAllowedExternalHref } from "@/lib/utils/safe-url";

type IdDocType = "id_document" | "id_document_back";

/**
 * The renter's driver's license, front and back. Photos are stored once on the customer's profile
 * and reused for every booking; uploading here saves to the profile as well.
 */
export function DetailIdPhotos({
  frontUrl,
  backUrl,
  saving,
  onUpload,
}: {
  frontUrl?: string | null;
  backUrl?: string | null;
  saving: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>, docType: IdDocType) => void;
}) {
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold flex items-center gap-2">
        <FileText className="w-4 h-4" />
        Driver&apos;s license
      </h3>
      <p className="text-xs text-gray-500">
        {frontUrl
          ? "On file on the customer's profile and reused for every booking."
          : "Not on file yet. Uploads here are saved to the customer's profile for future bookings."}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <IdSide label="Front" url={frontUrl} docType="id_document" saving={saving} onUpload={onUpload} />
        <IdSide label="Back" url={backUrl} docType="id_document_back" saving={saving} onUpload={onUpload} />
      </div>
    </div>
  );
}

function IdSide({
  label,
  url,
  docType,
  saving,
  onUpload,
}: {
  label: string;
  url?: string | null;
  docType: IdDocType;
  saving: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>, docType: IdDocType) => void;
}) {
  const href = url ? isAllowedExternalHref(url) : undefined;
  const isPdf = Boolean(url && /\.pdf($|\?)/i.test(url));
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-gray-500">{label}</p>
      {url && href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="block rounded-lg border overflow-hidden bg-gray-50">
          {isPdf ? (
            <span className="flex h-20 items-center justify-center text-xs text-blue-600">View PDF</span>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={href} alt={`License ${label.toLowerCase()}`} className="h-20 w-full object-contain" />
          )}
        </a>
      ) : (
        <div className="flex h-20 items-center justify-center rounded-lg border border-dashed text-xs text-gray-400">
          Not on file
        </div>
      )}
      <label className="block">
        <input
          type="file"
          accept="image/*,.pdf"
          onChange={(e) => {
            onUpload(e, docType);
            e.target.value = "";
          }}
          disabled={saving}
          className="hidden"
        />
        <span className="text-xs text-blue-600 hover:text-blue-700 cursor-pointer flex items-center gap-1">
          <Upload className="w-3 h-3" />
          {url ? `Replace ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
        </span>
      </label>
    </div>
  );
}
