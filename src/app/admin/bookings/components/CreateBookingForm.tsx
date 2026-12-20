"use client";

import React, { useState, useRef, useEffect } from "react";
import { X, Check, AlertTriangle, Calculator, Upload, User, Car, CalendarDays, Package, CreditCard, Clock, Shield, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Select } from "@/components/ui/select";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { logger } from "@/lib/utils/logger";
import { isSellableExtra } from "@/lib/extras-policy";
import { isValidEmailFormat } from "@/lib/utils/validation";
import {
  Vehicle,
  CustomerOption,
  AVAILABLE_EXTRAS,
  PAYMENT_METHODS,
  TIME_SLOTS,
} from "../types";
import { Location } from "@/lib/types";
import {
  nextWeeklyDueOnOrAfter,
  upsertRecurringBookingMeta,
  RECURRING_PERIOD_TYPE_OPTIONS,
  WEEKLY_DUE_DAY_OPTIONS,
  type RecurringPeriodType,
  type WeeklyDueDay,
} from "@/lib/utils/recurring-booking";
import { calculatePricing } from "@/lib/utils/price-calculator";
import { useCreateBookingPricing } from "../hooks/use-create-booking-pricing";
import { useCreateBookingOverlap } from "../hooks/use-create-booking-overlap";
import { useCreateBookingCustomerSearch } from "../hooks/use-create-booking-customer-search";
import { CreateBookingCustomerSearch } from "./CreateBookingCustomerSearch";
import { BookingFormSectionHeader } from "@/components/forms/booking-form-section-header";
import { FormField } from "@/components/ui/form-field";
import { LocationCombobox } from "@/components/location-combobox";

interface CreateBookingFormProps {
  vehicles: Vehicle[];
  allCustomers: CustomerOption[];
  onClose: () => void;
  onCreated: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
  /** Admin/staff vs owner portal — affects API endpoint and customer search UI. */
  variant?: "admin" | "owner";
  createEndpoint?: string;
  /** When true, omits Card chrome and uses sticky header/footer for sheet layout. */
  embeddedInSheet?: boolean;
  prefillData?: {
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  };
}

const emptyForm = {
  customerName: "",
  customerEmail: "",
  customerPhone: "",
  vehicleId: "",
  pickupDate: "",
  returnDate: "",
  pickupTime: "10:00",
  returnTime: "10:00",
  totalPrice: 0,
  deposit: 0,
  status: "pending",
  selectedExtras: [] as string[],
  paymentMethod: "stripe",
  isRecurringLongTerm: false,
  periodType: "weekly" as RecurringPeriodType,
  weeklyDueDay: "",
};

export default function CreateBookingForm({
  vehicles,
  allCustomers,
  onClose,
  onCreated,
  onError,
  onSuccess,
  variant = "admin",
  createEndpoint = "/api/bookings",
  embeddedInSheet = false,
  prefillData,
}: CreateBookingFormProps) {
  const isOwnerVariant = variant === "owner";
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(false);
  const [locations, setLocationsState] = useState<Location[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [locationsError, setLocationsError] = useState<string | null>(null);
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [returnLocationId, setReturnLocationId] = useState("");
  const [differentDropoff, setDifferentDropoff] = useState(false);
  const [idDocument, setIdDocument] = useState<File | null>(null);
  const [customerIdOnFile, setCustomerIdOnFile] = useState(false);
  const [idDocumentPreview, setIdDocumentPreview] = useState<string | null>(null);
  const idInputRef = useRef<HTMLInputElement>(null);

  const { manualPriceOverride, setManualPriceOverride, calculateHours, restoreAutoPrice } =
    useCreateBookingPricing({ form, setForm, vehicles, onError });
  const { hasOverlappingBookings } = useCreateBookingOverlap(form);
  const customerSearch = useCreateBookingCustomerSearch(allCustomers);

  // Prefill data if provided
  useEffect(() => {
    if (prefillData) {
      setForm((prev) => ({
        ...prev,
        customerName: prefillData.customerName || "",
        customerEmail: prefillData.customerEmail || "",
        customerPhone: prefillData.customerPhone || "",
      }));
    }
  }, [prefillData]);

  useEffect(() => {
    if (!form.isRecurringLongTerm || !form.pickupDate) return;
    if (form.periodType === "daily") {
      setForm((prev) =>
        prev.returnDate === prev.pickupDate
          ? prev
          : { ...prev, returnDate: prev.pickupDate }
      );
      return;
    }
    if (!form.weeklyDueDay) return;
    const firstDue = nextWeeklyDueOnOrAfter(
      form.pickupDate,
      form.weeklyDueDay as WeeklyDueDay
    );
    setForm((prev) =>
      prev.returnDate === firstDue ? prev : { ...prev, returnDate: firstDue }
    );
  }, [
    form.isRecurringLongTerm,
    form.periodType,
    form.weeklyDueDay,
    form.pickupDate,
  ]);

  // Fetch locations
  useEffect(() => {
    let cancelled = false;
    adminFetch("/api/admin/locations?active=true")
      .then(r => r.json())
      .then(data => {
        if (data.success && !cancelled) {
          setLocationsState(data.data);
          setLocationsError(null);
          const def = (data.data || []).find((l: Location) => l.is_default);
          if (def) {
            setPickupLocationId(def.id);
            setReturnLocationId(def.id);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          logger.error("Failed to load locations:", err);
          setLocationsError("Failed to load locations");
          onError("Could not load pickup/dropoff locations");
        }
      })
      .finally(() => {
        if (!cancelled) setLocationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onError]);

  const selectCustomer = (customer: CustomerOption) => {
    setForm((prev) => ({
      ...prev,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
    }));
    setCustomerIdOnFile(Boolean(customer.idOnFile));
    customerSearch.setShowDropdown(false);
    customerSearch.setSearchValue("");
  };

  // Handle ID document file change
  const handleIdFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onError("File too large. Maximum size is 10MB.");
      return;
    }
    setIdDocument(file);
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = (ev) => setIdDocumentPreview(ev.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setIdDocumentPreview(null);
    }
  };

  // Toggle extra
  const toggleExtra = (extraId: string) => {
    setForm((prev) => ({
      ...prev,
      selectedExtras: prev.selectedExtras.includes(extraId)
        ? prev.selectedExtras.filter((id) => id !== extraId)
        : [...prev.selectedExtras, extraId],
    }));
  };

  // Validate form
  const validate = () => {
    if (!form.customerName.trim()) {
      onError("Customer name is required");
      return false;
    }
    if (!form.customerEmail.trim()) {
      onError("Customer email is required");
      return false;
    }
    if (form.customerEmail && !isValidEmailFormat(form.customerEmail)) {
      onError("Please enter a valid email address");
      return false;
    }
    if (!form.customerPhone.trim()) {
      onError("Customer phone is required");
      return false;
    }
    // Basic phone validation (10+ digits)
    const phoneDigits = form.customerPhone.replace(/\D/g, "");
    if (phoneDigits.length < 10) {
      onError("Please enter a valid phone number (at least 10 digits)");
      return false;
    }
    if (!form.vehicleId) {
      onError("Vehicle is required");
      return false;
    }
    if (!form.pickupDate) {
      onError("Pickup date is required");
      return false;
    }
    if (!form.returnDate) {
      onError("Return date is required");
      return false;
    }
    if (form.returnDate < form.pickupDate) {
      onError("Return date must be on or after pickup date");
      return false;
    }
    // If pickup and return date are the same, return time must be after pickup time
    if (form.returnDate === form.pickupDate) {
      if (form.returnTime <= form.pickupTime) {
        onError("Return time must be after pickup time when on the same day");
        return false;
      }
    }
    if (form.totalPrice <= 0) {
      onError(
        form.isRecurringLongTerm
          ? form.periodType === "daily"
            ? "Daily rate must be greater than zero"
            : "Weekly rate must be greater than zero"
          : "Total price must be greater than zero"
      );
      return false;
    }
    if (
      form.isRecurringLongTerm &&
      form.periodType === "weekly" &&
      !form.weeklyDueDay
    ) {
      onError("Weekly due day is required for weekly recurring long-term bookings");
      return false;
    }
    return true;
  };

  // Submit form
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      const pickupLoc = locations.find(l => l.id === pickupLocationId);
      const returnLoc = locations.find(l => l.id === (differentDropoff ? returnLocationId : pickupLocationId));
      const pickupSurcharge = pickupLoc?.surcharge ?? 0;
      const returnSurcharge = differentDropoff ? (returnLoc?.surcharge ?? 0) : 0;
      const payload = {
        customerName: form.customerName,
        customerEmail: form.customerEmail,
        customerPhone: form.customerPhone || null,
        vehicleId: form.vehicleId,
        pickupDate: form.pickupDate,
        returnDate: form.returnDate,
        pickupTime: form.pickupTime,
        returnTime: form.returnTime,
        totalPrice: form.totalPrice,
        deposit: form.deposit,
        status: form.status,
        selectedExtras: form.selectedExtras,
        paymentMethod: form.paymentMethod,
        pickup_location_id: pickupLocationId || null,
        return_location_id: (differentDropoff ? returnLocationId : pickupLocationId) || null,
        pickup_location_name: pickupLoc?.name || null,
        return_location_name: returnLoc?.name || null,
        location_surcharge: pickupSurcharge + returnSurcharge,
        adminNotes: form.isRecurringLongTerm
          ? upsertRecurringBookingMeta("", {
              isRecurringLongTerm: true,
              periodType: form.periodType,
              weeklyDueDay:
                form.periodType === "weekly"
                  ? (form.weeklyDueDay as WeeklyDueDay)
                  : undefined,
            })
          : "",
      };

      const res = await adminFetch(createEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const error = await res.json();
        onError(error.message || "Failed to create booking");
        return;
      }

      const data = await res.json();
      const bookingId = data.data?.id || data.id;

      // Upload ID document if provided (a failed upload never fails the booking)
      let idUploadFailed = false;
      if (idDocument && bookingId) {
        try {
          const formData = new FormData();
          formData.append("file", idDocument);
          formData.append("bookingId", bookingId);
          formData.append("type", "id_document");
          const uploadRes = await adminFetch("/api/bookings/upload", {
            method: "POST",
            body: formData,
          });
          idUploadFailed = !uploadRes.ok;
        } catch {
          idUploadFailed = true;
        }
      }

      if (idUploadFailed) {
        onError("Booking created, but the ID upload failed. You can upload it later from the booking details.");
      } else {
        onSuccess("Booking created successfully");
      }
      setForm(emptyForm);
      customerSearch.setSearchValue("");
      setManualPriceOverride(false);
      setIdDocument(null);
      setIdDocumentPreview(null);
      onCreated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const selectedVehicle = vehicles.find((v) => v.id === form.vehicleId);
  const hours = calculateHours();
  const previewPricing = selectedVehicle && hours
    ? calculatePricing(
      hours,
      selectedVehicle.dailyRate ?? 0,
      AVAILABLE_EXTRAS.map((extra) => ({ ...extra, selected: form.selectedExtras.includes(extra.id) })),
    )
    : null;

  /* ── Completion progress ── */
  const completedSteps = [
    form.customerName && form.customerEmail && form.customerPhone,
    form.vehicleId,
    form.pickupDate && form.returnDate,
    true, // extras are optional
  ].filter(Boolean).length;
  const progressPercent = Math.round((completedSteps / 4) * 100);

  const header = (
    <div
      className={
        embeddedInSheet
          ? "sticky top-0 z-10 shrink-0 bg-gradient-to-r from-violet-600 to-indigo-600 px-4 sm:px-6 py-4"
          : "bg-gradient-to-r from-violet-600 to-indigo-600 px-4 sm:px-6 py-4 rounded-t-xl"
      }
    >
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-white font-semibold text-lg">New Booking</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1 h-1.5 bg-white/20 rounded-full overflow-hidden">
          <div
            className="h-full bg-white rounded-full transition-all duration-500 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <span className="text-white/80 text-xs font-medium">{progressPercent}%</span>
      </div>
    </div>
  );

  const actionButtons = (
    <div className="flex gap-3 justify-end">
      <Button type="button" onClick={onClose} variant="outline" disabled={loading} className="px-5 min-h-[44px]">
        Cancel
      </Button>
      <Button
        type="submit"
        form={embeddedInSheet ? "create-booking-form" : undefined}
        disabled={loading}
        className="bg-violet-600 hover:bg-violet-700 text-white px-6 shadow-sm shadow-violet-200 min-h-[44px]"
      >
        {loading ? (
          <span className="flex items-center gap-2">
            <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" /> Creating...
          </span>
        ) : (
          "Create Booking"
        )}
      </Button>
    </div>
  );

  const formBody = (
      <form
        id={embeddedInSheet ? "create-booking-form" : undefined}
        onSubmit={handleSubmit}
        className={embeddedInSheet ? "flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 sm:space-y-8" : "p-4 sm:p-6 space-y-6 sm:space-y-8"}
      >

        {/* ═══ SECTION 1: Customer ═══ */}
        <section className="space-y-4">
          <BookingFormSectionHeader
            icon={User}
            title="Customer Information"
            subtitle={isOwnerVariant ? "Enter guest details for this reservation" : "Search existing or add new customer"}
          />

          {/* Search dropdown — staff only */}
          {!isOwnerVariant && (
            <CreateBookingCustomerSearch
              searchValue={customerSearch.searchValue}
              searchingCustomers={customerSearch.searchingCustomers}
              filteredCustomers={customerSearch.filteredCustomers}
              showDropdown={customerSearch.showDropdown}
              dropdownRef={customerSearch.dropdownRef}
              searchInputRef={customerSearch.searchInputRef}
              onSearchChange={customerSearch.handleSearchChange}
              onFocus={() => customerSearch.searchValue && customerSearch.setShowDropdown(true)}
              onSelect={selectCustomer}
            />
          )}

          {!isOwnerVariant && (
          <div className="relative flex items-center gap-3 py-1">
            <div className="flex-1 border-t border-hairline" />
            <span className="text-xs text-ink-dim font-medium">or enter details manually</span>
            <div className="flex-1 border-t border-hairline" />
          </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required>
              <Input
                type="text"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                placeholder="John Doe"
                className="focus-visible:outline-2 focus-visible:outline-violet-600"
              />
            </FormField>
            <FormField label="Email Address" required>
              <Input
                type="email"
                value={form.customerEmail}
                onChange={(e) => { setForm({ ...form, customerEmail: e.target.value }); setCustomerIdOnFile(false); }}
                placeholder="john@example.com"
                className="focus-visible:outline-2 focus-visible:outline-violet-600"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Phone Number" required>
              <Input
                type="tel"
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                placeholder="+1 (555) 123-4567"
                className="focus-visible:outline-2 focus-visible:outline-violet-600"
              />
            </FormField>
            {!isOwnerVariant && customerIdOnFile ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">ID Document</label>
              <p className="flex items-center gap-2 px-3 py-2 rounded-lg border border-green-200 bg-green-50 text-sm text-green-700">
                <FileText className="w-4 h-4 shrink-0" /> On file on their profile
              </p>
            </div>
            ) : !isOwnerVariant ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">ID Document <span className="text-ink-dim font-normal">(optional, saved to their profile)</span></label>
              <input
                ref={idInputRef}
                type="file"
                accept="image/*,.pdf"
                onChange={handleIdFileChange}
                className="hidden"
              />
              {idDocumentPreview ? (
                <div className="relative inline-block">
                  <img src={idDocumentPreview} alt="ID preview" className="h-[38px] w-auto rounded-lg border border-hairline object-cover" />
                  <button type="button" aria-label="Remove ID photo" onClick={() => { setIdDocument(null); setIdDocumentPreview(null); if (idInputRef.current) idInputRef.current.value = ""; }} className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full p-0.5 shadow hover:bg-red-600">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : idDocument ? (
                <div className="flex items-center gap-2 px-3 py-2 bg-fill-subtle rounded-lg border border-hairline">
                  <FileText className="w-4 h-4 text-ink-dim shrink-0" />
                  <span className="text-sm text-ink-muted truncate flex-1">{idDocument.name}</span>
                  <button type="button" aria-label="Remove ID file" onClick={() => { setIdDocument(null); if (idInputRef.current) idInputRef.current.value = ""; }} className="text-red-600 hover:text-red-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => idInputRef.current?.click()}
                  className="flex items-center gap-2 px-3 py-2 border border-dashed border-hairline-strong rounded-lg text-sm text-ink-dim hover:border-violet-400 hover:text-violet-600 hover:bg-violet-50/50 transition-colors w-full"
                >
                  <Upload className="w-4 h-4" />
                  Upload license, passport, or ID
                </button>
              )}
            </div>
            ) : null}
          </div>
        </section>

        {/* ═══ SECTION 2: Vehicle ═══ */}
        <section className="space-y-4">
          <BookingFormSectionHeader icon={Car} title="Vehicle Selection" subtitle="Choose from available fleet" />

          <Select
            value={form.vehicleId}
            onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}
          >
            <option value="">Select a vehicle...</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id} disabled={!v.isAvailable}>
                {v.year} {v.make} {v.model} — ${v.dailyRate}/day{!v.isAvailable ? " (Unavailable)" : ""}
              </option>
            ))}
          </Select>

          {/* Selected vehicle preview card */}
          {selectedVehicle && (
            <div className="flex items-center gap-4 p-3 bg-violet-50 border border-violet-100 rounded-xl">
              <div className="w-12 h-12 rounded-lg bg-violet-100 flex items-center justify-center text-violet-600 shrink-0">
                <Car className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-ink">{selectedVehicle.year} {selectedVehicle.make} {selectedVehicle.model}</p>
                <p className="text-xs text-ink-muted">{selectedVehicle.year} &middot; {selectedVehicle.isAvailable ? "Available" : "Unavailable"}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-lg font-bold text-violet-600">${selectedVehicle.dailyRate}</p>
                <p className="text-[10px] text-ink-dim uppercase tracking-wide">per day</p>
              </div>
            </div>
          )}

          {hasOverlappingBookings && (
            <div className="flex gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-lg">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-amber-800">This vehicle has overlapping bookings for the selected dates. Proceed with caution.</div>
            </div>
          )}
        </section>

        {/* ═══ SECTION 3: Dates & Location ═══ */}
        <section className="space-y-4">
          <BookingFormSectionHeader icon={CalendarDays} title="Rental Period" subtitle="Set pickup and return schedule" />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Pickup Date <span className="text-red-600">*</span></label>
              <DatePicker
                value={form.pickupDate}
                onChange={(val) => setForm({ ...form, pickupDate: val })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Pickup Time <span className="text-red-600">*</span></label>
              <Select
                value={form.pickupTime}
                onChange={(e) => setForm({ ...form, pickupTime: e.target.value })}
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot.value} value={slot.value}>{slot.label}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Return Date <span className="text-red-600">*</span></label>
              <DatePicker
                value={form.returnDate}
                onChange={(val) => setForm({ ...form, returnDate: val })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Return Time <span className="text-red-600">*</span></label>
              <Select
                value={form.returnTime}
                onChange={(e) => setForm({ ...form, returnTime: e.target.value })}
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot.value} value={slot.value}>{slot.label}</option>
                ))}
              </Select>
            </div>
          </div>

          {/* Duration badge */}
          {hours > 0 && (
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full text-xs font-medium">
                <Clock className="w-3 h-3" />
                {hours} hour{hours !== 1 ? "s" : ""}
              </div>
            </div>
          )}

          {/* Locations */}
          {!locationsLoading && (
            <div className="space-y-3 pt-1">
              {locationsError && (
                <p className="text-xs text-amber-700">{locationsError}</p>
              )}
              <LocationCombobox
                label="Pickup Location"
                locations={locations}
                value={pickupLocationId}
                enableAddressSearch={!isOwnerVariant}
                onLocationsChange={setLocationsState}
                onChange={(id) => {
                  setPickupLocationId(id);
                  if (!differentDropoff) setReturnLocationId(id);
                }}
              />
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={differentDropoff} onChange={(e) => { setDifferentDropoff(e.target.checked); if (!e.target.checked) setReturnLocationId(pickupLocationId); }} className="rounded border-hairline-strong text-violet-600 focus:ring-violet-500" />
                <span className="text-xs text-ink-muted">Different dropoff location</span>
              </label>
              {differentDropoff && (
                <LocationCombobox
                  label="Dropoff Location"
                  locations={locations}
                  value={returnLocationId}
                  enableAddressSearch={!isOwnerVariant}
                  onLocationsChange={setLocationsState}
                  onChange={setReturnLocationId}
                />
              )}
            </div>
          )}
        </section>

        {/* ═══ SECTION 4: Extras ═══ */}
        <section className="space-y-4">
          <BookingFormSectionHeader icon={Package} title="Extras" subtitle="Optional add-ons for this booking. Renters bring their own insurance." />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {AVAILABLE_EXTRAS.filter(isSellableExtra).map((extra) => {
              const isSelected = form.selectedExtras.includes(extra.id);
              return (
                <button
                  key={extra.id}
                  type="button"
                  onClick={() => toggleExtra(extra.id)}
                  className={`p-3.5 border-2 rounded-xl text-left transition-all ${
                    isSelected
                      ? "border-violet-500 bg-violet-50 shadow-sm shadow-violet-100"
                      : "border-hairline bg-white hover:border-hairline-strong hover:shadow-sm"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                        isSelected ? "bg-violet-500 border-violet-500" : "border-hairline-strong"
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 text-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm text-ink">
                        {extra.name}
                      </div>
                      <div className="text-xs text-ink-dim mt-0.5">{extra.description}</div>
                      <div className="text-xs font-semibold text-violet-600 mt-1">
                        ${extra.pricePerDay}
                        {extra.billingType === "per-day" && "/day"}
                        {extra.billingType === "per-day-capped" && ` (max $${extra.maxPrice})`}
                        {extra.billingType === "one-time" && " one-time"}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ═══ SECTION 5: Payment & Pricing ═══ */}
        <section className="space-y-4">
          <BookingFormSectionHeader icon={CreditCard} title="Payment & Pricing" subtitle="Review total and payment method" />

          {/* Price breakdown summary */}
          {selectedVehicle && previewPricing && !manualPriceOverride && (
            <div className="bg-fill-subtle rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between text-ink-muted">
                <span>${previewPricing.hourlyRate.toFixed(2)}/hour &times; {previewPricing.baseHours} hour{previewPricing.baseHours !== 1 ? "s" : ""}</span>
                <span>${previewPricing.baseTotal.toFixed(2)}</span>
              </div>
              {previewPricing.extrasTotal > 0 && (
                <div className="flex justify-between text-ink-muted">
                  <span>Extras & add-ons</span>
                  <span>${previewPricing.extrasTotal.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-ink-muted">
                <span>Tax (8%)</span>
                <span>${previewPricing.tax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold text-ink pt-2 border-t border-hairline">
                <span>Estimated Total (rounded to 0/5 cents)</span>
                <span className="text-violet-600">${previewPricing.total.toFixed(2)}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">
                {form.isRecurringLongTerm
                  ? form.periodType === "daily"
                    ? "Daily Rate ($)"
                    : "Weekly Rate ($)"
                  : "Total Price ($)"}
              </label>
              <div className="relative">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.totalPrice}
                  onChange={(e) => {
                    const amount = parseFloat(e.target.value);
                    setManualPriceOverride(true);
                    setForm({ ...form, totalPrice: isNaN(amount) ? 0 : Math.max(0, amount) });
                  }}
                  placeholder="0.00"
                  className={manualPriceOverride ? "border-amber-400 bg-amber-50/50 pr-10" : ""}
                />
                {manualPriceOverride && (
                  <button
                    type="button"
                    onClick={restoreAutoPrice}
                    title="Recalculate from daily rate"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-violet-500 hover:text-violet-700 hover:bg-violet-50 rounded-md transition-colors"
                  >
                    <Calculator className="w-4 h-4" />
                  </button>
                )}
              </div>
              {manualPriceOverride && (
                <p className="text-[10px] text-amber-600 mt-1 font-medium">Custom price — tap calculator to restore</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Amount Paid ($)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.deposit}
                onChange={(e) => {
                  const amount = parseFloat(e.target.value);
                  setForm({ ...form, deposit: isNaN(amount) ? 0 : Math.max(0, amount) });
                }}
                placeholder="0.00"
              />
              <p className="text-[10px] text-ink-dim mt-1">
                {form.deposit === 0 && form.totalPrice > 0
                  ? "No payment recorded"
                  : form.deposit > 0 && form.deposit < form.totalPrice
                  ? `$${(form.totalPrice - form.deposit).toFixed(2)} remaining`
                  : form.deposit >= form.totalPrice && form.totalPrice > 0
                  ? "Fully paid"
                  : "Leave at $0 if unpaid"}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">Payment Method</label>
              <Select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>{method.label}</option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-2.5 bg-indigo-50 border border-indigo-100 rounded-lg text-sm text-indigo-700">
            <Shield className="w-4 h-4 shrink-0" />
            <span>Status: <strong>Pending</strong> — confirm after the customer signs the rental agreement</span>
          </div>
        </section>

        {/* ═══ SECTION 6: Recurring Long-Term (staff only) ═══ */}
        {!isOwnerVariant ? (
        <section className="space-y-4">
          <BookingFormSectionHeader
            icon={CalendarDays}
            title="Recurring Long-Term (Optional)"
            subtitle="Enable for day-to-day or week-to-week long-term renters"
          />

          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input
              type="checkbox"
              checked={form.isRecurringLongTerm}
              onChange={(e) =>
                setForm({
                  ...form,
                  isRecurringLongTerm: e.target.checked,
                  weeklyDueDay: e.target.checked ? form.weeklyDueDay : "",
                })
              }
              className="rounded border-hairline-strong accent-violet-600"
            />
            Mark this booking as recurring long-term
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">
                Period type{" "}
                {form.isRecurringLongTerm ? <span className="text-red-600">*</span> : null}
              </label>
              <Select
                value={form.periodType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    periodType: e.target.value as RecurringPeriodType,
                    weeklyDueDay:
                      e.target.value === "daily" ? "" : form.weeklyDueDay,
                  })
                }
                disabled={!form.isRecurringLongTerm}
              >
                {RECURRING_PERIOD_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {type === "daily" ? "Day to day" : "Week to week"}
                  </option>
                ))}
              </Select>
            </div>
            {form.periodType === "weekly" ? (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-ink-dim mb-1.5">
                  Weekly Due Day{" "}
                  {form.isRecurringLongTerm ? <span className="text-red-600">*</span> : null}
                </label>
                <Select
                  value={form.weeklyDueDay}
                  onChange={(e) => setForm({ ...form, weeklyDueDay: e.target.value })}
                  disabled={!form.isRecurringLongTerm}
                >
                  <option value="">Select due day...</option>
                  {WEEKLY_DUE_DAY_OPTIONS.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>
        </section>
        ) : null}

        {!embeddedInSheet ? actionButtons : null}
      </form>
  );

  if (embeddedInSheet) {
    return (
      <div className="flex flex-col h-full min-h-0 max-h-[92dvh] md:max-h-none md:h-full">
        {header}
        {formBody}
        <div className="sticky bottom-0 shrink-0 border-t border-hairline glass-bar px-4 py-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {actionButtons}
        </div>
      </div>
    );
  }

  return (
    <Card className="border-violet-200">
      {header}
      {formBody}
    </Card>
  );
}
