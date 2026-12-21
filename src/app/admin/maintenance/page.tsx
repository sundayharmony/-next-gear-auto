"use client";

import { isInService } from "@/lib/vehicles/service-status";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import {
  Wrench,
  Plus,
  CheckCircle,
  Clock,
  X,
  DollarSign,
  AlertTriangle,
  Search,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminPageHeader, AdminPageBody } from "@/components/admin/admin-shell";
import { Vehicle } from "@/lib/types";
import { logger } from "@/lib/utils/logger";
import { AdminStatusBanner } from "@/components/admin/ui-feedback";
import { adminPanelConfig, type StaffPanelConfig } from "@/lib/admin/staff-panel-config";
import {
  emptyRecord,
  type FormState,
  type MaintenanceRecord,
} from "./maintenance-types";
import { draftsFromLineItems } from "@/components/admin/document-line-items-editor";
import { lineItemsForEditing, resolveMaintenanceCost } from "./maintenance-cost";
import { formatStatusLabel } from "./maintenance-status-utils";
import { useMaintenanceUpload } from "./use-maintenance-upload";
import { MaintenanceList } from "./maintenance-list";
import { MaintenanceFormModal } from "./maintenance-form-modal";
import { MaintenanceDetailPanel } from "./maintenance-detail-panel";
import { useConfirm } from "@/components/staff/confirm-dialog";
import { readApiJson } from "@/lib/utils/read-api-json";

export default function AdminMaintenancePage({
  panelConfig = adminPanelConfig,
}: {
  panelConfig?: StaffPanelConfig;
}) {
  const confirmAction = useConfirm();
  const panelBase = panelConfig.panelBase;
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const { error, setError, success, setSuccess } = useAutoToast();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "in-progress" | "completed">("all");
  const [showAddForm, setShowAddForm] = useState(false);
  const [newRecord, setNewRecord] = useState<FormState>(emptyRecord);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // Deep link from a vehicle's page: /maintenance?vehicle_id=… (read once on mount).
  const [vehicleIdFilter, setVehicleIdFilter] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = new URLSearchParams(window.location.search).get("vehicle_id");
    if (id) setVehicleIdFilter(id);
  }, []);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const addFormRef = useRef<HTMLDivElement>(null);

  const [selectedRecord, setSelectedRecord] = useState<MaintenanceRecord | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [detailEditMode, setDetailEditMode] = useState(false);
  const [detailEditData, setDetailEditData] = useState<FormState>({} as FormState);

  const {
    uploadingPhoto,
    tempNewPhotos,
    handlePhotoUpload,
    removePhoto,
    revokeTempPhotoUrls,
    resetTempPhotos,
  } = useMaintenanceUpload({
    setRecords,
    setNewRecord,
    setError,
    selectedRecord,
    setSelectedRecord,
    detailEditMode,
    setDetailEditData,
  });

  const cancelAddForm = useCallback(() => {
    revokeTempPhotoUrls(newRecord.photoUrls);
    resetTempPhotos();
    setShowAddForm(false);
    setNewRecord(emptyRecord);
  }, [newRecord.photoUrls, revokeTempPhotoUrls, resetTempPhotos]);

  useEffect(() => {
    if (showAddForm && addFormRef.current) {
      addFormRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [showAddForm]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        (e.target as HTMLElement).blur();
        return;
      }
      if (showDetail) {
        if (detailEditMode) {
          setDetailEditMode(false);
        } else {
          closeDetail();
        }
      } else if (showAddForm) {
        cancelAddForm();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [showDetail, detailEditMode, showAddForm, saving, cancelAddForm]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [recordsRes, vehiclesRes] = await Promise.all([
        adminFetch("/api/admin/maintenance"),
        adminFetch("/api/admin/vehicles"),
      ]);

      if (!recordsRes.ok || !vehiclesRes.ok) throw new Error("Failed to fetch");
      const recordsData = await recordsRes.json();
      const vehiclesData = await vehiclesRes.json();

      if (recordsData?.success && Array.isArray(recordsData.data)) {
        setRecords(recordsData.data);
      } else {
        setError("Failed to load maintenance records");
      }

      if (vehiclesData?.success && Array.isArray(vehiclesData.data)) {
        setVehicles(vehiclesData.data);
      }
    } catch (err) {
      logger.error("Failed to fetch data:", err);
      setError("Network error — could not load data");
    }
    setLoading(false);
  }, [setError]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = records.filter((r) => {
      const matchesStatus = statusFilter === "all" || r.status === statusFilter;
      if (vehicleIdFilter && r.vehicleId !== vehicleIdFilter) return false;
      const matchesSearch =
        !q ||
        [r.title, r.description, r.vehicleName, r.notes].some((field) =>
          field?.toLowerCase().includes(q)
        );
      return matchesStatus && matchesSearch;
    });

    if (statusFilter !== "all") return filtered;

    const statusOrder: Record<MaintenanceRecord["status"], number> = {
      pending: 0,
      "in-progress": 1,
      completed: 2,
    };

    return [...filtered].sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);
  }, [records, statusFilter, searchQuery, vehicleIdFilter]);

  const totalCost = useMemo(
    () => records.reduce((sum, r) => sum + (r.cost || 0), 0),
    [records]
  );

  const statusCounts = useMemo(
    () => ({
      all: records.length,
      pending: records.filter((r) => r.status === "pending").length,
      "in-progress": records.filter((r) => r.status === "in-progress").length,
      completed: records.filter((r) => r.status === "completed").length,
    }),
    [records]
  );

  const openDetail = (record: MaintenanceRecord) => {
    setSelectedRecord(record);
    setShowDetail(true);
    setDetailEditMode(false);
  };

  const closeDetail = () => {
    setShowDetail(false);
    setDetailEditMode(false);
    setSelectedRecord(null);
  };

  const startDetailEdit = () => {
    if (!selectedRecord) return;
    setDetailEditData({
      ...selectedRecord,
      lineDrafts: draftsFromLineItems(lineItemsForEditing(selectedRecord)),
    });
    setDetailEditMode(true);
  };

  const saveDetailEdit = async () => {
    if (!selectedRecord) return;
    if (!detailEditData.title?.trim()) {
      setError("Title is required");
      return;
    }
    const costs = resolveMaintenanceCost(detailEditData.lineDrafts);
    if (!costs.ok) {
      setError(costs.message);
      return;
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/maintenance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedRecord.id,
          vehicleId: detailEditData.vehicleId,
          title: detailEditData.title,
          description: detailEditData.description,
          status: detailEditData.status,
          cost: costs.cost,
          lineItems: costs.lineItems,
          startedDate: detailEditData.startedDate,
          completedDate: detailEditData.completedDate,
          notes: detailEditData.notes,
          photoUrls: detailEditData.photoUrls,
        }),
      });

      const data = await readApiJson(res);
      if (data.success) {
        const updatedRecord: MaintenanceRecord = {
          ...selectedRecord,
          vehicleId: detailEditData.vehicleId,
          vehicleName: detailEditData.vehicleName,
          title: detailEditData.title,
          description: detailEditData.description,
          status: detailEditData.status,
          cost: costs.cost,
          lineItems: data.warning ? [] : costs.lineItems,
          startedDate: detailEditData.startedDate,
          completedDate: detailEditData.completedDate,
          notes: detailEditData.notes,
          photoUrls: detailEditData.photoUrls,
        };
        setRecords((prev) => prev.map((r) => (r.id === selectedRecord.id ? updatedRecord : r)));
        setSelectedRecord(updatedRecord);
        setDetailEditMode(false);
        if (data.warning) setError(data.warning);
        else setSuccess("Maintenance record updated successfully");
      } else {
        setError(data.message || "Failed to save changes");
      }
    } catch {
      setError("Network error — could not save changes");
    }
    setSaving(false);
  };

  const addRecord = async () => {
    if (!newRecord.vehicleId || !newRecord.title) {
      setError("Vehicle and Title are required");
      return;
    }
    const costs = resolveMaintenanceCost(newRecord.lineDrafts);
    if (!costs.ok) {
      setError(costs.message);
      return;
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId: newRecord.vehicleId,
          title: newRecord.title,
          description: newRecord.description,
          status: newRecord.status,
          cost: costs.cost,
          lineItems: costs.lineItems,
          startedDate: newRecord.startedDate || null,
          completedDate: newRecord.completedDate || null,
          notes: newRecord.notes,
        }),
      });

      const data = await readApiJson(res);
      if (data.success) {
        const newId = data.data?.id;

        let failedUploads = 0;
        if (newId && tempNewPhotos.length > 0) {
          for (const file of tempNewPhotos) {
            try {
              const formData = new FormData();
              formData.append("file", file);
              formData.append("maintenanceId", newId);
              const uploadRes = await adminFetch("/api/admin/maintenance/upload", {
                method: "POST",
                body: formData,
              });
              if (!uploadRes.ok) failedUploads++;
            } catch (err) {
              logger.error("Failed to upload photo for new record:", err);
              failedUploads++;
            }
          }
        }

        revokeTempPhotoUrls(newRecord.photoUrls);
        resetTempPhotos();
        await fetchData();
        setShowAddForm(false);
        setNewRecord(emptyRecord);

        if (failedUploads > 0) {
          setError(
            `Record saved, but ${failedUploads} photo${failedUploads > 1 ? "s" : ""} failed to upload`
          );
        } else if (data.warning) {
          setError(data.warning);
        } else {
          setSuccess("Maintenance record created successfully");
        }
      } else {
        setError(data.message || "Failed to add record");
      }
    } catch {
      setError("Network error — could not add record");
    }
    setSaving(false);
  };

  const deleteRecord = async (id: string) => {
    const record = records.find((r) => r.id === id);
    const label = record
      ? `"${record.title}" for ${record.vehicleName || "unknown vehicle"}`
      : "this record";
    if (!(await confirmAction({ title: "Delete maintenance record?", description: `This permanently deletes ${label}.`, tone: "danger" }))) return;
    setDeletingId(id);
    try {
      const res = await adminFetch(`/api/admin/maintenance?id=${id}`, {
        method: "DELETE",
      });
      const data = await readApiJson(res);
      if (data.success) {
        setRecords((prev) => prev.filter((r) => r.id !== id));
        if (selectedRecord?.id === id) {
          closeDetail();
        }
        setSuccess("Maintenance record deleted successfully");
      } else {
        setError(data.message || "Failed to delete record");
      }
    } catch {
      setError("Network error — could not delete record");
    }
    setDeletingId(null);
  };

  return (
    <>
      <AdminPageHeader
        title="Maintenance Records"
        subtitle="Manage vehicle maintenance and repairs"
        actions={
          <Button
            onClick={() => setShowAddForm(!showAddForm)}
            className="bg-white text-violet-900 hover:bg-violet-50"
            aria-expanded={showAddForm}
          >
            {showAddForm ? (
              <>
                <X className="h-4 w-4 mr-2" /> Cancel
              </>
            ) : (
              <>
                <Plus className="h-4 w-4 mr-2" /> Add Record
              </>
            )}
          </Button>
        }
      />

      <AdminPageBody>
        <div aria-live="assertive">
          {error ? <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} /> : null}
          {success ? <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} /> : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5 mb-8">
          <Card className="transition-shadow hover:shadow-md">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-violet-100 p-2">
                <Wrench className="h-5 w-5 text-violet-600" aria-hidden="true" />
              </div>
              <div>
                <div className="text-2xl font-bold text-ink">{statusCounts.all}</div>
                <p className="text-sm text-ink-muted">Total Records</p>
              </div>
            </CardContent>
          </Card>
          <Card className="transition-shadow hover:shadow-md">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-yellow-100 p-2">
                <Clock className="h-5 w-5 text-yellow-600" aria-hidden="true" />
              </div>
              <div>
                <div className="text-2xl font-bold text-yellow-600">{statusCounts.pending}</div>
                <p className="text-sm text-ink-muted">Pending</p>
              </div>
            </CardContent>
          </Card>
          <Card className="transition-shadow hover:shadow-md">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-blue-100 p-2">
                <AlertTriangle className="h-5 w-5 text-blue-600" aria-hidden="true" />
              </div>
              <div>
                <div className="text-2xl font-bold text-blue-600">{statusCounts["in-progress"]}</div>
                <p className="text-sm text-ink-muted">In Progress</p>
              </div>
            </CardContent>
          </Card>
          <Card className="transition-shadow hover:shadow-md">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-green-100 p-2">
                <CheckCircle className="h-5 w-5 text-green-600" aria-hidden="true" />
              </div>
              <div>
                <div className="text-2xl font-bold text-green-600">{statusCounts.completed}</div>
                <p className="text-sm text-ink-muted">Completed</p>
              </div>
            </CardContent>
          </Card>
          <Card className="transition-shadow hover:shadow-md">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-fill p-2">
                <DollarSign className="h-5 w-5 text-ink-muted" aria-hidden="true" />
              </div>
              <div>
                <div className="text-2xl font-bold text-ink">
                  ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <p className="text-sm text-ink-muted">Total Cost</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {showAddForm && (
          <MaintenanceFormModal
            formRef={addFormRef}
            newRecord={newRecord}
            vehicles={vehicles.filter(isInService)}
            saving={saving}
            onRecordChange={setNewRecord}
            onCancel={cancelAddForm}
            onSave={addRecord}
            onPhotoUpload={handlePhotoUpload}
            onRemovePhoto={removePhoto}
          />
        )}

        <div className="flex flex-col sm:flex-row gap-4 mb-6">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute z-10 left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-dim" aria-hidden="true" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search records..."
              className="pl-9"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-dim hover:text-ink-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0">
            {(["all", "pending", "in-progress", "completed"] as const).map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                aria-pressed={statusFilter === status}
                className={`px-4 py-2 rounded-lg font-medium text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  statusFilter === status
                    ? "bg-violet-600 text-white"
                    : "bg-fill text-ink-muted hover:bg-fill-strong"
                }`}
              >
                {status === "all" ? "All" : formatStatusLabel(status)}{" "}
                ({status === "all" ? statusCounts.all : statusCounts[status]})
              </button>
            ))}
          </div>
        </div>

        {vehicleIdFilter ? (
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-medium text-violet-800">
            Vehicle: {records.find((r) => r.vehicleId === vehicleIdFilter)?.vehicleName || vehicles.find((v) => v.id === vehicleIdFilter)?.make || "selected vehicle"}
            <button
              type="button"
              onClick={() => setVehicleIdFilter(null)}
              className="rounded-full p-0.5 hover:bg-violet-100"
              aria-label="Show all vehicles"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {!loading && filteredRecords.length > 0 && (
          <p className="text-xs text-ink-dim mb-3">
            Showing {filteredRecords.length} of {records.length} record{records.length !== 1 ? "s" : ""}
            {searchQuery && <> matching &ldquo;{searchQuery}&rdquo;</>}
          </p>
        )}

        <MaintenanceList
          loading={loading}
          records={records}
          filteredRecords={filteredRecords}
          searchQuery={searchQuery}
          panelBase={panelBase}
          onOpenDetail={openDetail}
        />
      </AdminPageBody>

      {showDetail && selectedRecord && (
        <MaintenanceDetailPanel
          selectedRecord={selectedRecord}
          detailEditMode={detailEditMode}
          detailEditData={detailEditData}
          vehicles={vehicles}
          panelBase={panelBase}
          saving={saving}
          deletingId={deletingId}
          uploadingPhoto={uploadingPhoto}
          onClose={closeDetail}
          onStartEdit={startDetailEdit}
          onCancelEdit={() => setDetailEditMode(false)}
          onSaveEdit={saveDetailEdit}
          onDelete={deleteRecord}
          onEditDataChange={setDetailEditData}
          onPhotoUpload={handlePhotoUpload}
          onRemovePhoto={removePhoto}
        />
      )}
    </>
  );
}
