"use client";

import { Car, IdCard, ListChecks, Plus, Tag, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { InsuranceCardManager } from "@/components/admin/insurance-card-manager";
import {
  VehicleRegistrationManager,
  type RegistrationSummary,
} from "@/components/admin/vehicle-registration-manager";
import type { VehicleCategory } from "@/lib/types";
import {
  CATEGORIES,
  emptyVehicle,
  FUEL_TYPE_OPTIONS,
  MAX_VEHICLE_YEAR,
  TRANSMISSION_OPTIONS,
  type VehicleFormState,
} from "./vehicle-form-defaults";
import { Affix, Field, FormSection, num } from "./vehicle-form-ui";

export interface SectionProps {
  form: VehicleFormState;
  setForm: (form: VehicleFormState) => void;
  idPrefix: string;
}

export function BasicsSection({ form, setForm, idPrefix }: SectionProps) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <FormSection icon={Car} title="Vehicle basics" description="What the car is and how it shows on the website.">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Year" htmlFor={id("year")}>
          <Input
            id={id("year")}
            type="number"
            inputMode="numeric"
            value={form.year ?? ""}
            onChange={(e) => setForm({ ...form, year: num(e.target.value, MAX_VEHICLE_YEAR - 1) })}
            min="1990"
            max={MAX_VEHICLE_YEAR}
          />
        </Field>
        <Field label="Make" htmlFor={id("make")} required>
          <Input id={id("make")} value={form.make || ""} onChange={(e) => setForm({ ...form, make: e.target.value })} placeholder="e.g. Toyota" required />
        </Field>
        <Field label="Model" htmlFor={id("model")} required>
          <Input id={id("model")} value={form.model || ""} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="e.g. Camry" required />
        </Field>
        <Field label="Category" htmlFor={id("category")}>
          <Select
            id={id("category")}
            value={form.category || "sedan"}
            onChange={(e) => setForm({ ...form, category: e.target.value as VehicleCategory })}
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat.charAt(0).toUpperCase() + cat.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Color" htmlFor={id("color")} className="col-span-1 sm:col-span-2">
          <Input id={id("color")} value={form.color || ""} onChange={(e) => setForm({ ...form, color: e.target.value })} placeholder="e.g. White" />
        </Field>
        <Field label="Mileage" htmlFor={id("mileage")} className="col-span-1 sm:col-span-2">
          <Affix suffix="mi">
            <Input
              id={id("mileage")}
              type="number"
              inputMode="numeric"
              value={form.mileage || 0}
              onChange={(e) => setForm({ ...form, mileage: num(e.target.value) })}
              min="0"
            />
          </Affix>
        </Field>
      </div>
      <Field label="Description" htmlFor={id("description")} hint="Shown to customers on the vehicle page.">
        <Textarea
          id={id("description")}
          value={form.description || ""}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Brief description of the vehicle"
          rows={3}
        />
      </Field>
    </FormSection>
  );
}

export function ListingSection({ form, setForm, idPrefix }: SectionProps) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <FormSection icon={Tag} title="Pricing & listing" description="Rate and whether customers can see and book it.">
      <Field label="Daily rate" htmlFor={id("rate")} required>
        <Affix prefix="$" suffix="/day">
          <Input
            id={id("rate")}
            type="number"
            inputMode="decimal"
            value={form.dailyRate || 0}
            onChange={(e) => setForm({ ...form, dailyRate: num(e.target.value) })}
            min="0"
          />
        </Affix>
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Bookable" htmlFor={id("available")}>
          <Select id={id("available")} value={form.isAvailable ? "yes" : "no"} onChange={(e) => setForm({ ...form, isAvailable: e.target.value === "yes" })}>
            <option value="yes">Available</option>
            <option value="no">Unavailable</option>
          </Select>
        </Field>
        <Field label="On website" htmlFor={id("published")}>
          <Select id={id("published")} value={form.isPublished !== false ? "yes" : "no"} onChange={(e) => setForm({ ...form, isPublished: e.target.value === "yes" })}>
            <option value="yes">Visible</option>
            <option value="no">Hidden</option>
          </Select>
        </Field>
        <Field label="Condition" htmlFor={id("maintenance")}>
          <Select
            id={id("maintenance")}
            value={form.maintenanceStatus || "good"}
            onChange={(e) => setForm({ ...form, maintenanceStatus: e.target.value as VehicleFormState["maintenanceStatus"] })}
          >
            <option value="good">Good</option>
            <option value="needs-service">Needs service</option>
            <option value="in-maintenance">In maintenance</option>
          </Select>
        </Field>
      </div>
    </FormSection>
  );
}

export function IdentificationSection({
  form,
  setForm,
  idPrefix,
  formKey,
  isSaving,
  onError,
  onRegistrationChange,
}: SectionProps & {
  formKey: string;
  isSaving: boolean;
  onError: (message: string) => void;
  onRegistrationChange?: (summary: RegistrationSummary) => void;
}) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <FormSection icon={IdCard} title="Registration & ID" description="Plate, VIN and the paperwork that goes in the glovebox.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="License plate" htmlFor={id("plate")}>
          <Input
            id={id("plate")}
            value={form.licensePlate || ""}
            onChange={(e) => setForm({ ...form, licensePlate: e.target.value.toUpperCase() })}
            placeholder="ABC-1234"
            className="font-mono uppercase tracking-wide"
          />
        </Field>
        <Field label="VIN" htmlFor={id("vin")}>
          <Input
            id={id("vin")}
            value={form.vin || ""}
            onChange={(e) => setForm({ ...form, vin: e.target.value.toUpperCase() })}
            placeholder="17-character VIN"
            maxLength={17}
            className="font-mono uppercase tracking-wide"
          />
        </Field>
      </div>
      <div>
        <p className="mb-2 text-xs font-medium text-ink-muted">Registration</p>
        <VehicleRegistrationManager vehicleId={formKey} onChange={onRegistrationChange} onError={onError} disabled={isSaving} />
      </div>
      <div className="border-t border-hairline pt-4">
        <InsuranceCardManager
          vehicleId={formKey}
          images={form.insuranceCardUrls || []}
          onImagesChange={(insuranceCardUrls) => setForm({ ...form, insuranceCardUrls })}
          onError={onError}
          disabled={isSaving}
        />
      </div>
    </FormSection>
  );
}

export function FeaturesSpecsSection({
  form,
  setForm,
  idPrefix,
  onAddFeature,
  onRemoveFeature,
  formKey,
}: SectionProps & {
  formKey: string;
  onAddFeature: (formKey: string, featureInput: string) => void;
  onRemoveFeature: (index: number, formKey: string) => void;
}) {
  const id = (k: string) => `${idPrefix}-${k}`;
  const specs = form.specs || emptyVehicle.specs;
  const setSpec = (patch: Partial<typeof specs>) => setForm({ ...form, specs: { ...specs, ...patch } });
  return (
    <FormSection icon={ListChecks} title="Features & specs" description="Listed on the vehicle page so renters know what they get." className="xl:col-span-2">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Seats" htmlFor={id("passengers")}>
          <Input id={id("passengers")} type="number" value={specs.passengers ?? 5} onChange={(e) => setSpec({ passengers: num(e.target.value, 1) })} min="1" />
        </Field>
        <Field label="Bags" htmlFor={id("luggage")}>
          <Input id={id("luggage")} type="number" value={specs.luggage ?? 2} onChange={(e) => setSpec({ luggage: num(e.target.value) })} min="0" />
        </Field>
        <Field label="Doors" htmlFor={id("doors")}>
          <Input id={id("doors")} type="number" value={specs.doors ?? 4} onChange={(e) => setSpec({ doors: num(e.target.value, 4) })} min="2" max="5" />
        </Field>
        <Field label="MPG" htmlFor={id("mpg")}>
          <Input id={id("mpg")} type="number" value={specs.mpg ?? 30} onChange={(e) => setSpec({ mpg: num(e.target.value) })} min="5" />
        </Field>
        <Field label="Transmission" htmlFor={id("transmission")}>
          <Select id={id("transmission")} value={specs.transmission || "Automatic"} onChange={(e) => setSpec({ transmission: e.target.value as (typeof TRANSMISSION_OPTIONS)[number] })}>
            {TRANSMISSION_OPTIONS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Fuel" htmlFor={id("fuel")}>
          <Select id={id("fuel")} value={specs.fuelType || "Gasoline"} onChange={(e) => setSpec({ fuelType: e.target.value as (typeof FUEL_TYPE_OPTIONS)[number] })}>
            {FUEL_TYPE_OPTIONS.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Features" htmlFor={id("feature")}>
        {(form.features || []).length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {(form.features || []).map((feature, idx) => (
              <Badge key={`${feature}-${idx}`} variant="secondary" className="flex items-center gap-1">
                {feature}
                <button type="button" onClick={() => onRemoveFeature(idx, formKey)} aria-label={`Remove ${feature}`} className="ml-1 hover:text-red-600">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}
        <div className="flex gap-2">
          <Input
            id={id("feature")}
            value={form.featureInput || ""}
            onChange={(e) => setForm({ ...form, featureInput: e.target.value })}
            placeholder="Add a feature (e.g. Leather seats)"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAddFeature(formKey, form.featureInput || "");
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!form.featureInput?.trim()}
            aria-label="Add feature"
            onClick={() => onAddFeature(formKey, form.featureInput || "")}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Add
          </Button>
        </div>
      </Field>
    </FormSection>
  );
}
