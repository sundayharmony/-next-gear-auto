"use client";

import { useRef, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { cleanupTempVehicleImages } from "@/components/admin/vehicle-image-manager";
import { Vehicle, getVehicleDisplayName } from "@/lib/types";
import { emptyVehicle, type VehicleFormState } from "./vehicle-form";
import { useConfirm } from "@/components/staff/confirm-dialog";

interface UseVehicleActionsOptions {
  setVehicles: React.Dispatch<React.SetStateAction<Vehicle[]>>;
  invalidateVehicles: () => Promise<void>;
  setError: (message: string | null) => void;
  setSuccess: (message: string | null) => void;
}

export function useVehicleActions({
  setVehicles,
  invalidateVehicles,
  setError,
  setSuccess,
}: UseVehicleActionsOptions) {
  const confirmAction = useConfirm();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<VehicleFormState>({ ...emptyVehicle });
  const [showAddForm, setShowAddForm] = useState(false);
  const [newVehicle, setNewVehicle] = useState<VehicleFormState>(emptyVehicle);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const editFormRef = useRef<HTMLDivElement>(null);

  const cancelAddForm = () => {
    void cleanupTempVehicleImages(newVehicle.images || []);
    setShowAddForm(false);
    setNewVehicle(emptyVehicle);
  };

  const syncVehicleImagesInList = (vehicleId: string, images: string[]) => {
    setVehicles((prev) =>
      prev.map((v) => (v.id === vehicleId ? { ...v, images } : v))
    );
  };

  const syncRegistrationInList = (vehicleId: string, summary: { count: number; expiresOn: string | null }) => {
    setVehicles((prev) =>
      prev.map((v) =>
        v.id === vehicleId
          ? { ...v, registrationDocCount: summary.count, registrationExpiresOn: summary.expiresOn }
          : v
      )
    );
  };

  const toggleAvailability = async (vehicle: Vehicle) => {
    setTogglingId(vehicle.id);
    try {
      const res = await adminFetch("/api/admin/vehicles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: vehicle.id,
          isAvailable: !vehicle.isAvailable,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === vehicle.id
              ? { ...v, isAvailable: !v.isAvailable }
              : v
          )
        );
        setSuccess(
          `${getVehicleDisplayName(vehicle)} marked as ${!vehicle.isAvailable ? "available" : "unavailable"}`
        );
      } else {
        setError(data.message || "Failed to update availability");
      }
    } catch {
      setError("Network error — could not update availability");
    } finally {
      setTogglingId(null);
    }
  };

  const startEdit = (vehicle: Vehicle) => {
    if (showAddForm) {
      cancelAddForm();
    }
    setEditingId(vehicle.id);
    setEditForm({ ...vehicle });
    setTimeout(() => {
      editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  };

  const saveEdit = async () => {
    if (!editingId || !editForm) return;
    if (!editForm.make?.trim() || !editForm.model?.trim()) {
      setError("Make and Model are required");
      return;
    }
    if (!editForm.dailyRate || editForm.dailyRate <= 0 || !Number.isFinite(editForm.dailyRate)) {
      setError("Daily rate must be a positive number");
      return;
    }
    const currentYear = new Date().getFullYear();
    if (!editForm.year || editForm.year < 1990 || editForm.year > currentYear + 1) {
      setError(`Year must be between 1990 and ${currentYear + 1}`);
      return;
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/vehicles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          year: editForm.year,
          make: editForm.make.trim(),
          model: editForm.model.trim(),
          category: editForm.category,
          images: editForm.images,
          specs: editForm.specs,
          dailyRate: editForm.dailyRate,
          features: editForm.features,
          isAvailable: editForm.isAvailable,
          isPublished: editForm.isPublished,
          description: editForm.description,
          color: editForm.color,
          mileage: editForm.mileage,
          licensePlate: editForm.licensePlate,
          vin: editForm.vin,
          maintenanceStatus: editForm.maintenanceStatus,
          purchasePrice: editForm.purchasePrice,
          isFinanced: editForm.isFinanced,
          monthlyPayment: editForm.monthlyPayment,
          monthlyInsurance: editForm.monthlyInsurance,
          paymentDayOfMonth: editForm.paymentDayOfMonth,
          financingStartDate: editForm.financingStartDate || null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setVehicles((prev) =>
          prev.map((v) => {
            if (v.id !== editingId) return v;
            const { featureInput: _, ...vehicleFields } = editForm;
            return { ...v, ...vehicleFields };
          })
        );
        setEditingId(null);
        setSuccess("Vehicle updated successfully!");
      } else {
        setError(data.message || "Failed to save changes");
      }
    } catch {
      setError("Network error — could not save changes");
    } finally {
      setSaving(false);
    }
  };

  const addVehicle = async () => {
    if (!newVehicle.make?.trim() || !newVehicle.model?.trim()) {
      setError("Make and Model are required");
      return;
    }
    const currentYear = new Date().getFullYear();
    if (!newVehicle.year || newVehicle.year < 1990 || newVehicle.year > currentYear + 1) {
      setError(`Year must be between 1990 and ${currentYear + 1}`);
      return;
    }
    if (newVehicle.mileage !== undefined && newVehicle.mileage !== null && newVehicle.mileage < 0) {
      setError("Mileage cannot be negative");
      return;
    }
    if (!newVehicle.dailyRate || newVehicle.dailyRate <= 0 || !Number.isFinite(newVehicle.dailyRate)) {
      setError("Daily rate must be a positive number");
      return;
    }
    if (newVehicle.make.trim().length > 50) {
      setError("Make must be 50 characters or less");
      return;
    }
    if (newVehicle.model.trim().length > 100) {
      setError("Model must be 100 characters or less");
      return;
    }
    if (newVehicle.description && newVehicle.description.length > 500) {
      setError("Description must be 500 characters or less");
      return;
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: newVehicle.year,
          make: newVehicle.make.trim(),
          model: newVehicle.model.trim(),
          category: newVehicle.category,
          images: newVehicle.images || [],
          specs: newVehicle.specs,
          dailyRate: newVehicle.dailyRate,
          features: newVehicle.features || [],
          isAvailable: newVehicle.isAvailable,
          isPublished: newVehicle.isPublished,
          description: newVehicle.description,
          color: newVehicle.color,
          mileage: newVehicle.mileage,
          licensePlate: newVehicle.licensePlate,
          vin: newVehicle.vin,
          maintenanceStatus: newVehicle.maintenanceStatus,
          purchasePrice: newVehicle.purchasePrice,
          isFinanced: newVehicle.isFinanced,
          monthlyPayment: newVehicle.monthlyPayment,
          monthlyInsurance: newVehicle.monthlyInsurance,
          paymentDayOfMonth: newVehicle.paymentDayOfMonth,
          financingStartDate: newVehicle.financingStartDate || null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        await invalidateVehicles();
        setShowAddForm(false);
        setNewVehicle(emptyVehicle);
        setSuccess("Vehicle added successfully!");
      } else {
        setError(data.message || "Failed to add vehicle");
      }
    } catch {
      setError("Network error — could not add vehicle");
    } finally {
      setSaving(false);
    }
  };

  /** Archive, mark sold, or restore. Returns an error message, or null when saved. */
  const setServiceStatus = async (
    vehicle: Vehicle,
    body: { status: "archived" | "sold" | "in_service"; date?: string; salePrice?: number }
  ): Promise<string | null> => {
    setDeletingId(vehicle.id);
    try {
      const res = await adminFetch(`/api/admin/vehicles/${encodeURIComponent(vehicle.id)}/service-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.success) return data?.message || "Failed to update vehicle";
      // Reload so derived fields (loan end date, sale details) match the server everywhere.
      await invalidateVehicles();
      if (editingId === vehicle.id) setEditingId(null);
      return null;
    } catch {
      return "Network error — could not update vehicle";
    } finally {
      setDeletingId(null);
    }
  };

  const archiveVehicle = async (vehicle: Vehicle) => {
    const name = getVehicleDisplayName(vehicle);
    const confirmed = await confirmAction({
      title: `Move ${name} to Not in Service?`,
      description:
        "It comes off the website and can't be booked. Its bookings, expenses, maintenance and earnings all stay in your finances, and you can restore it any time.",
      confirmLabel: "Move to Not in Service",
    });
    if (!confirmed) return;
    const message = await setServiceStatus(vehicle, { status: "archived" });
    if (message) setError(message);
    else setSuccess(`${name} moved to Not in Service`);
  };

  const markVehicleSold = async (vehicle: Vehicle, sale: { date: string; salePrice?: number }) => {
    const message = await setServiceStatus(vehicle, { status: "sold", ...sale });
    if (!message) setSuccess(`${getVehicleDisplayName(vehicle)} marked as sold`);
    return message;
  };

  const restoreVehicle = async (vehicle: Vehicle) => {
    const name = getVehicleDisplayName(vehicle);
    const confirmed = await confirmAction({
      title: `Restore ${name}?`,
      description: "It returns to your fleet as a hidden draft. Edit it to publish it and mark it available.",
      confirmLabel: "Restore vehicle",
    });
    if (!confirmed) return;
    const message = await setServiceStatus(vehicle, { status: "in_service" });
    if (message) setError(message);
    else setSuccess(`${name} restored as a draft. Edit it to publish it again.`);
  };

  const addFeature = (formKey: "new" | string, featureInput: string) => {
    const trimmed = featureInput.trim();
    if (!trimmed) return;

    if (formKey === "new") {
      setNewVehicle((prev) => {
        const existing = (prev.features || []).map((f) => f.toLowerCase());
        if (existing.includes(trimmed.toLowerCase())) return { ...prev, featureInput: "" };
        return {
          ...prev,
          features: [...(prev.features || []), trimmed],
          featureInput: "",
        };
      });
    } else {
      setEditForm((prev) => {
        const existing = (prev.features || []).map((f) => f.toLowerCase());
        if (existing.includes(trimmed.toLowerCase())) return { ...prev, featureInput: "" };
        return {
          ...prev,
          features: [...(prev.features || []), trimmed],
          featureInput: "",
        };
      });
    }
  };

  const removeFeature = (index: number, formKey: "new" | string) => {
    if (formKey === "new") {
      setNewVehicle((prev) => ({
        ...prev,
        features: (prev.features || []).filter((_, i) => i !== index),
      }));
    } else {
      setEditForm((prev) => ({
        ...prev,
        features: (prev.features || []).filter((_, i) => i !== index),
      }));
    }
  };

  return {
    editingId,
    setEditingId,
    editForm,
    setEditForm,
    showAddForm,
    setShowAddForm,
    newVehicle,
    setNewVehicle,
    saving,
    deletingId,
    togglingId,
    editFormRef,
    cancelAddForm,
    syncVehicleImagesInList,
    syncRegistrationInList,
    toggleAvailability,
    startEdit,
    saveEdit,
    addVehicle,
    archiveVehicle,
    markVehicleSold,
    restoreVehicle,
    addFeature,
    removeFeature,
  };
}
