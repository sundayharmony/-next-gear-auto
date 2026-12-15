"use client";

import { Check, Image as ImageIcon, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VehicleImageManager } from "@/components/admin/vehicle-image-manager";
import type { RegistrationSummary } from "@/components/admin/vehicle-registration-manager";
import { VehicleRegistrationBadge } from "@/components/admin/vehicle-registration-badge";
import type { VehicleFormState } from "./vehicle-form-defaults";
import { VehicleFinanceFields } from "./vehicle-finance-fields";
import { BasicsSection, FeaturesSpecsSection, IdentificationSection, ListingSection } from "./vehicle-form-sections";
import { FormSection } from "./vehicle-form-ui";

export {
  CATEGORIES,
  emptyVehicle,
  MAX_VEHICLE_YEAR,
  type VehicleFormState,
} from "./vehicle-form-defaults";

export interface VehicleFormProps {
  form: VehicleFormState;
  setForm: (form: VehicleFormState) => void;
  formKey: "new" | string;
  onSave: () => void;
  onCancel: () => void;
  isSaving: boolean;
  onAddFeature: (formKey: "new" | string, featureInput: string) => void;
  onRemoveFeature: (index: number, formKey: "new" | string) => void;
  onSyncImages?: (vehicleId: string, images: string[]) => void;
  /** Registration uploads save immediately; keeps the vehicle list badge in step. */
  onRegistrationChange?: (vehicleId: string, summary: RegistrationSummary) => void;
  onError: (message: string) => void;
  hideSensitiveFields?: boolean;
}

export function VehicleForm({
  form,
  setForm,
  formKey,
  onSave,
  onCancel,
  isSaving,
  onAddFeature,
  onRemoveFeature,
  onSyncImages,
  onRegistrationChange,
  onError,
  hideSensitiveFields = false,
}: VehicleFormProps) {
  const isNew = formKey === "new";
  const idPrefix = `vehicle-${isNew ? "new" : formKey}`;
  const title = isNew ? "Add new vehicle" : `${form.year ?? ""} ${form.make ?? ""} ${form.model ?? ""}`.trim();
  const canSave = !isSaving && !!form.make?.trim() && !!form.model?.trim();

  const handleRegistration = (summary: RegistrationSummary) => {
    if (isNew) return;
    onRegistrationChange?.(formKey, summary);
  };

  return (
    <div className="mb-4 rounded-2xl border border-purple-200 bg-gray-50/70 shadow-sm">
      <div className="flex flex-col gap-2 border-b border-purple-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 rounded-t-2xl">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-purple-600">{isNew ? "New vehicle" : "Editing vehicle"}</p>
          <h3 className="truncate text-lg font-semibold text-gray-900">{title || "Untitled vehicle"}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {form.licensePlate && !hideSensitiveFields ? (
            <span className="rounded-md border border-gray-300 bg-white px-2 py-0.5 font-mono font-semibold tracking-wide text-gray-800">
              {form.licensePlate}
            </span>
          ) : null}
          <span className={`rounded-full border px-2 py-0.5 font-medium ${form.isAvailable ? "border-green-200 bg-green-50 text-green-700" : "border-gray-200 bg-gray-100 text-gray-600"}`}>
            {form.isAvailable ? "Available" : "Unavailable"}
          </span>
          <span className={`rounded-full border px-2 py-0.5 font-medium ${form.isPublished !== false ? "border-blue-200 bg-blue-50 text-blue-700" : "border-gray-200 bg-gray-100 text-gray-600"}`}>
            {form.isPublished !== false ? "On website" : "Hidden"}
          </span>
          {!hideSensitiveFields && !isNew ? (
            <VehicleRegistrationBadge docCount={form.registrationDocCount} expiresOn={form.registrationExpiresOn} />
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 p-3 sm:p-4 xl:grid-cols-2">
        <BasicsSection form={form} setForm={setForm} idPrefix={idPrefix} />
        <ListingSection form={form} setForm={setForm} idPrefix={idPrefix} />

        {!hideSensitiveFields && (
          <>
            <IdentificationSection
              form={form}
              setForm={setForm}
              idPrefix={idPrefix}
              formKey={formKey}
              isSaving={isSaving}
              onError={onError}
              onRegistrationChange={(summary) => {
                setForm({ ...form, registrationDocCount: summary.count, registrationExpiresOn: summary.expiresOn });
                handleRegistration(summary);
              }}
            />
            <VehicleFinanceFields form={form} setForm={setForm} idPrefix={idPrefix} />
          </>
        )}

        <FormSection
          icon={ImageIcon}
          title="Photos"
          description="Drag to reorder. The first photo is the main listing image."
          className="xl:col-span-2"
        >
          <VehicleImageManager
            vehicleId={formKey}
            images={form.images || []}
            onImagesChange={(images) => setForm({ ...form, images })}
            onSaved={!isNew && onSyncImages ? (images) => onSyncImages(formKey, images) : undefined}
            onError={onError}
            disabled={isSaving}
          />
        </FormSection>

        <FeaturesSpecsSection
          form={form}
          setForm={setForm}
          idPrefix={idPrefix}
          formKey={formKey}
          onAddFeature={onAddFeature}
          onRemoveFeature={onRemoveFeature}
        />
      </div>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+3.75rem)] z-20 flex items-center justify-between gap-2 rounded-b-2xl border-t border-purple-100 bg-white/95 px-4 py-3 backdrop-blur sm:px-5 lg:bottom-0">
        <p className="hidden text-xs text-gray-500 sm:block">
          {isNew ? "Photos upload now; everything else saves when you add the vehicle." : "Photos and registration save as you upload. Other changes save here."}
        </p>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button variant="outline" onClick={onCancel} className="flex-1 sm:flex-none">
            <X className="mr-1 h-4 w-4" /> Cancel
          </Button>
          <Button onClick={onSave} disabled={!canSave} className="flex-1 bg-purple-600 hover:bg-purple-700 sm:flex-none">
            {isSaving ? (
              <><RefreshCw className="mr-1 h-4 w-4 animate-spin" /> Saving...</>
            ) : (
              <><Check className="mr-1 h-4 w-4" /> {isNew ? "Add vehicle" : "Save changes"}</>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
