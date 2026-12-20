"use client";

import { useRef, useState } from "react";
import { Check, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { uploadBookingDocumentTemp } from "@/lib/bookings/upload-booking-document";
import { logger } from "@/lib/utils/logger";

export interface VerifyStepProps {
  uploadedFile: File | null;
  setUploadedFile: (file: File | null) => void;
  idDocumentUrl: string | null;
  setIdDocumentUrl: (url: string | null) => void;
  idDocumentBackUrl: string | null;
  /** Signed-in customer already has the front of their license on file. */
  idOnFile?: boolean;
  /** Signed-in customer already has the back of their license on file. */
  idBackOnFile?: boolean;
  setIdDocumentBackUrl: (url: string | null) => void;
  uploadingId: boolean;
  setUploadingId: (uploading: boolean) => void;
  uploadError: string;
  setUploadError: (error: string) => void;
  idRequiredError: string;
  setIdRequiredError: (error: string) => void;
}

export function VerifyStep({
  uploadedFile,
  setUploadedFile,
  idDocumentUrl,
  setIdDocumentUrl,
  idDocumentBackUrl,
  idOnFile = false,
  idBackOnFile = false,
  setIdDocumentBackUrl,
  uploadingId,
  setUploadingId,
  uploadError,
  setUploadError,
  idRequiredError,
  setIdRequiredError,
}: VerifyStepProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [backUploading, setBackUploading] = useState(false);
  const [backError, setBackError] = useState("");

  const hasValidIdUpload = !!idDocumentUrl && !uploadingId;
  const showOnFile = idOnFile && !hasValidIdUpload && !uploadingId && !uploadedFile;
  const showBackOnFile = idBackOnFile && !idDocumentBackUrl && !backUploading && !backFile;

  const handleFileUpload = async (file: File) => {
    setUploadError("");
    setIdRequiredError("");
    setUploadedFile(file);
    setUploadingId(true);

    try {
      const result = await uploadBookingDocumentTemp(file);
      if (result.ok) {
        setIdDocumentUrl(result.url);
        setIdRequiredError("");
      } else {
        setUploadError(result.error);
        setUploadedFile(null);
      }
    } catch (err) {
      logger.error("ID upload error:", err);
      setUploadError("Failed to upload ID document. Please try again.");
      setUploadedFile(null);
    }
    setUploadingId(false);
  };

  const handleBackUpload = async (file: File) => {
    setBackError("");
    setBackFile(file);
    setBackUploading(true);
    setUploadingId(true); // keeps "Continue" disabled until the photo is saved
    try {
      const result = await uploadBookingDocumentTemp(file);
      if (result.ok) {
        setIdDocumentBackUrl(result.url);
      } else {
        setBackError(result.error);
        setBackFile(null);
      }
    } catch (err) {
      logger.error("ID back upload error:", err);
      setBackError("Failed to upload the back of your license. Please try again.");
      setBackFile(null);
    }
    setBackUploading(false);
    setUploadingId(false);
  };

  return (
    <Card>
      <CardContent className="p-6">
        <h2 className="text-xl font-semibold text-ink mb-1">ID Verification</h2>
        <p className="text-sm text-ink-dim mb-6">Upload the front of your driver&apos;s license for verification, then the back (it has a barcode that lets us confirm your details quickly).</p>
        <h3 className="text-sm font-semibold text-ink mb-2">Front of license</h3>

        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFileUpload(file);
          }}
        />

        {showOnFile ? (
          <div className="rounded-xl border-2 border-green-300 bg-green-50 p-6 text-center">
            <Check className="mx-auto h-10 w-10 text-green-500 mb-3" />
            <p className="text-sm font-medium text-green-700">The front of your license is already on file</p>
            <p className="mt-1 text-xs text-ink-dim">{idBackOnFile ? "We'll reuse it, nothing to upload." : "You only need to add the back below."}</p>
            <div className="mt-4 flex justify-center">
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                Upload a new front photo instead
              </Button>
            </div>
          </div>
        ) : hasValidIdUpload || (uploadedFile && uploadingId) ? (
          <div className="rounded-xl border-2 border-green-300 bg-green-50 p-6 text-center">
            <Check className="mx-auto h-10 w-10 text-green-500 mb-3" />
            <p className="text-sm font-medium text-green-700">
              {uploadingId ? "Uploading..." : "File uploaded successfully"}
            </p>
            {uploadedFile && (
              <p className="mt-1 text-xs text-ink-dim">
                {uploadedFile.name} ({(uploadedFile.size / 1024).toFixed(0)} KB)
              </p>
            )}
            <div className="mt-4 flex justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setUploadedFile(null);
                  setIdDocumentUrl(null);
                  setIdRequiredError("");
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              >
                <X className="h-3.5 w-3.5 mr-1" /> Remove
              </Button>
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                Replace File
              </Button>
            </div>
          </div>
        ) : (
          <div
            className="rounded-xl border-2 border-dashed border-hairline-strong p-8 text-center transition-colors hover:border-violet-400 cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              e.currentTarget.classList.add("border-violet-500", "bg-violet-50");
            }}
            onDragLeave={(e) => {
              e.currentTarget.classList.remove("border-violet-500", "bg-violet-50");
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.currentTarget.classList.remove("border-violet-500", "bg-violet-50");
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileUpload(file);
            }}
          >
            <Upload className="mx-auto h-12 w-12 text-gray-300 mb-3" />
            <p className="text-sm font-medium text-ink-muted">Upload Driver&apos;s License</p>
            <p className="mt-1 text-xs text-ink-dim">
              Drag & drop or click to browse — JPG, PNG, WebP, or PDF (large photos are compressed automatically)
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
            >
              Choose File
            </Button>
          </div>
        )}

        {uploadError && <p role="alert" className="mt-3 text-sm text-red-700">{uploadError}</p>}

        {!hasValidIdUpload && !uploadingId && !idOnFile && (
          // A prompt until the customer tries to continue; red only for an actual error.
          <p
            role={idRequiredError ? "alert" : undefined}
            className={`mt-3 text-sm ${idRequiredError ? "text-red-700" : "text-ink-muted"}`}
          >
            {idRequiredError || "Please upload a photo of your ID to continue"}
          </p>
        )}

        <h3 className="mt-8 mb-2 text-sm font-semibold text-ink">
          Back of license {!idBackOnFile && <span className="font-normal text-ink-dim">(recommended)</span>}
        </h3>
        <input
          ref={backInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleBackUpload(file);
          }}
        />
        {showBackOnFile ? (
          <div className="rounded-xl border-2 border-green-300 bg-green-50 p-5 text-center">
            <Check className="mx-auto h-8 w-8 text-green-500 mb-2" />
            <p className="text-sm font-medium text-green-700">The back of your license is already on file</p>
            <div className="mt-3 flex justify-center">
              <Button variant="outline" size="sm" onClick={() => backInputRef.current?.click()}>
                Upload a new back photo instead
              </Button>
            </div>
          </div>
        ) : idDocumentBackUrl || backUploading ? (
          <div className="rounded-xl border-2 border-green-300 bg-green-50 p-5 text-center">
            <Check className="mx-auto h-8 w-8 text-green-500 mb-2" />
            <p className="text-sm font-medium text-green-700">
              {backUploading ? "Uploading..." : "Back of license uploaded"}
            </p>
            {backFile && (
              <p className="mt-1 text-xs text-ink-dim">
                {backFile.name} ({(backFile.size / 1024).toFixed(0)} KB)
              </p>
            )}
            <div className="mt-3 flex justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setBackFile(null);
                  setIdDocumentBackUrl(null);
                  if (backInputRef.current) backInputRef.current.value = "";
                }}
              >
                <X className="h-3.5 w-3.5 mr-1" /> Remove
              </Button>
              <Button variant="outline" size="sm" onClick={() => backInputRef.current?.click()}>
                Replace File
              </Button>
            </div>
          </div>
        ) : (
          <div
            className="rounded-xl border-2 border-dashed border-hairline-strong p-6 text-center transition-colors hover:border-violet-400 cursor-pointer"
            onClick={() => backInputRef.current?.click()}
          >
            <Upload className="mx-auto h-10 w-10 text-gray-300 mb-2" />
            <p className="text-sm font-medium text-ink-muted">Upload back of license</p>
            <p className="mt-1 text-xs text-ink-dim">JPG, PNG, WebP, or PDF. Make sure the barcode is in focus.</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={(e) => {
                e.stopPropagation();
                backInputRef.current?.click();
              }}
            >
              Choose File
            </Button>
          </div>
        )}
        {backError && <p role="alert" className="mt-3 text-sm text-red-700">{backError}</p>}

        <p className="mt-4 text-xs text-ink-dim">Your ID will be verified before or at pickup.</p>
      </CardContent>
    </Card>
  );
}
