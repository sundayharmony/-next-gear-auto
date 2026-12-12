"use client";

import React, { useEffect, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { Tag, Plus, Pencil, Trash2, Check, X, RefreshCw, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { AdminPageBody, AdminPageHeader } from "@/components/admin/admin-shell";
import { logger } from "@/lib/utils/logger";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import { AdminStatusBanner, AdminEmptyState } from "@/components/admin/ui-feedback";
import { formatDate } from "@/lib/utils/date-helpers";
import { adminPanelConfig, type StaffPanelConfig } from "@/lib/admin/staff-panel-config";
import { useConfirm } from "@/components/staff/confirm-dialog";

interface PromoCode {
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  minBookingAmount: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string | null;
  description: string;
  isActive?: boolean;
}

/** expires_at may come back as a date or a full timestamp; normalize to YYYY-MM-DD. */
function expiryDay(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^\d{4}-\d{2}-\d{2}/.exec(String(value));
  return m ? m[0] : "";
}

function isExpired(value: string | null | undefined): boolean {
  const day = expiryDay(value);
  if (!day) return false;
  // Valid through the end of the expiry day (local time).
  return new Date(`${day}T23:59:59`) < new Date();
}

export default function AdminPromoCodesPage({
  panelConfig: _panelConfig = adminPanelConfig,
}: {
  panelConfig?: StaffPanelConfig;
}) {
  const confirmAction = useConfirm();
  const [codes, setCodes] = useState<PromoCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<PromoCode>>({});
  const { error, setError, success, setSuccess } = useAutoToast();
  const [newCode, setNewCode] = useState<Partial<PromoCode>>({
    code: "",
    discountType: "percentage",
    discountValue: 10,
    minBookingAmount: 0,
    maxUses: 100,
    description: "",
    expiresAt: "",
  });


  const fetchCodes = async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/api/admin/promo-codes");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) setCodes(data.data);
    } catch (err) {
      logger.error("Failed to fetch promo codes:", err);
      setError("Failed to load promo codes");
    }
    setLoading(false);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  useEffect(() => { fetchCodes(); }, []);

  const activeCount = codes.filter((c) => c.isActive !== false && !isExpired(c.expiresAt) && (c.maxUses == null || (c.usedCount || 0) < c.maxUses)).length;

  const addCode = async () => {
    // Validation
    if (!newCode.code || !newCode.code.trim()) {
      setError("Code is required");
      return;
    }
    if (!newCode.discountValue || newCode.discountValue <= 0) {
      setError("Discount value must be greater than 0");
      return;
    }
    if (newCode.discountType === "percentage" && newCode.discountValue > 100) {
      setError("Percentage discount cannot exceed 100%");
      return;
    }
    if (newCode.maxUses !== undefined && newCode.maxUses !== null && newCode.maxUses <= 0) {
      setError("Max uses must be greater than 0 if set");
      return;
    }
    if (newCode.minBookingAmount !== undefined && newCode.minBookingAmount < 0) {
      setError("Minimum booking amount cannot be negative");
      return;
    }

    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/promo-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newCode),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        await fetchCodes();
        setShowAddForm(false);
        setNewCode({ code: "", discountType: "percentage", discountValue: 10, minBookingAmount: 0, maxUses: 100, description: "", expiresAt: "" });
        setSuccess("Promo code created successfully");
      } else {
        setError(data.message || "Failed to create code");
      }
    } catch {
      setError("Network error — could not create promo code");
    }
    setSaving(false);
  };

  const saveEdit = async () => {
    if (!editingCode) return;

    // Validation
    if (!editForm.discountValue || editForm.discountValue <= 0) {
      setError("Discount value must be greater than 0");
      return;
    }
    if (editForm.discountType === "percentage" && editForm.discountValue > 100) {
      setError("Percentage discount cannot exceed 100%");
      return;
    }
    if (editForm.maxUses !== undefined && editForm.maxUses !== null && editForm.maxUses <= 0) {
      setError("Max uses must be greater than 0 if set");
      return;
    }
    if (editForm.minBookingAmount !== undefined && editForm.minBookingAmount < 0) {
      setError("Minimum booking amount cannot be negative");
      return;
    }

    setSaving(true);
    try {
      const originalCode = codes.find((c) => c.code === editingCode);
      const updateData = { code: editingCode, ...originalCode, ...editForm };
      const res = await adminFetch("/api/admin/promo-codes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updateData),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setCodes((prev) => prev.map((c) => c.code === editingCode ? { ...c, ...editForm } : c));
        setEditingCode(null);
        setSuccess("Promo code updated successfully");
      } else {
        setError(data.message || "Failed to update promo code");
      }
    } catch {
      setError("Network error — could not update promo code");
    } finally {
      setSaving(false);
    }
  };

  const deleteCode = async (code: string) => {
    if (!(await confirmAction({ title: `Delete promo code "${code}"?`, description: "Customers will no longer be able to use it.", tone: "danger" }))) return;
    try {
      const res = await adminFetch(`/api/admin/promo-codes?code=${encodeURIComponent(code)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setCodes((prev) => prev.filter((c) => c.code !== code));
      } else {
        setError(data.message || "Failed to delete promo code");
      }
    } catch {
      setError("Network error — could not delete promo code");
    }
  };

  return (
    <>
      <AdminPageHeader
        title="Promo Codes"
        subtitle={`${codes.length} promo ${codes.length === 1 ? "code" : "codes"} · ${activeCount} active`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchCodes}
              disabled={loading}
              className="page-hero-btn-outline"
              aria-label="Refresh promo codes"
            >
              <RefreshCw className={`h-3.5 w-3.5 sm:mr-1 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button size="sm" onClick={() => setShowAddForm(!showAddForm)} className="bg-white text-purple-900 hover:bg-gray-100">
              <Plus className="h-4 w-4 mr-1" /> New code
            </Button>
          </>
        }
      />

      <AdminPageBody>
        {/* Error Banner */}
        {error ? <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} /> : null}
        {success ? <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

        {/* Add Form */}
        {showAddForm && (
          <Card className="border-purple-200">
            <CardContent className="p-6">
              <h3 className="font-semibold text-gray-900 mb-4">Create Promo Code</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Code <span className="text-red-500">*</span></label>
                  <Input value={newCode.code || ""} onChange={(e) => setNewCode({ ...newCode, code: e.target.value.toUpperCase() })} placeholder="e.g. SUMMER20" className="uppercase focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Discount Type</label>
                  <Select value={newCode.discountType} onChange={(e) => setNewCode({ ...newCode, discountType: e.target.value as "percentage" | "fixed" })}>
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount ($)</option>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Discount Value</label>
                  <Input type="number" value={newCode.discountValue || 0} onChange={(e) => setNewCode({ ...newCode, discountValue: Number(e.target.value) })} className="focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Min Booking ($)</label>
                  <Input type="number" value={newCode.minBookingAmount || 0} onChange={(e) => setNewCode({ ...newCode, minBookingAmount: Number(e.target.value) })} className="focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Max Uses</label>
                  <Input type="number" value={newCode.maxUses || 100} onChange={(e) => setNewCode({ ...newCode, maxUses: Number(e.target.value) })} className="focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Expires At</label>
                  <DatePicker min={new Date().toISOString().split('T')[0]} value={newCode.expiresAt || ""} onChange={(val) => setNewCode({ ...newCode, expiresAt: val })} />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-gray-500 mb-1 block">Description</label>
                  <Input value={newCode.description || ""} onChange={(e) => setNewCode({ ...newCode, description: e.target.value })} placeholder="e.g. Summer 2026 special offer" className="focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <Button onClick={addCode} disabled={saving || !newCode.code}>{saving ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Creating...</> : "Create Code"}</Button>
                <Button variant="outline" onClick={() => setShowAddForm(false)}>Cancel</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {loading && codes.length === 0 ? (
          <div className="space-y-2" role="status" aria-label="Loading promo codes">
            {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl border border-gray-200/80 bg-white" />)}
          </div>
        ) : codes.length === 0 ? (
          <AdminEmptyState
            title="No promo codes yet"
            description="Create your first promo code to offer discounts at checkout."
            action={
              !showAddForm ? (
                <Button size="sm" onClick={() => setShowAddForm(true)}>
                  <Plus className="h-4 w-4 mr-1" /> New code
                </Button>
              ) : undefined
            }
          />
        ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-gray-50">
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Code</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Discount</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Min Amount</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Usage</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Expires</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                    <tr key={c.code} className="border-b last:border-0 hover:bg-gray-50 transition-colors">
                      {editingCode === c.code ? (
                        <>
                          <td className="px-4 py-3"><Badge className="bg-purple-100 text-purple-700 font-mono">{c.code}</Badge></td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <Select value={editForm.discountType || c.discountType} onChange={(e) => setEditForm({ ...editForm, discountType: e.target.value as "percentage" | "fixed" })} className="h-8 text-xs px-1 py-1">
                                <option value="percentage">%</option>
                                <option value="fixed">$</option>
                              </Select>
                              <Input type="number" value={editForm.discountValue ?? c.discountValue} onChange={(e) => setEditForm({ ...editForm, discountValue: Number(e.target.value) })} className="h-8 text-sm w-16 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" />
                            </div>
                          </td>
                          <td className="px-4 py-3"><Input type="number" value={editForm.minBookingAmount ?? c.minBookingAmount} onChange={(e) => setEditForm({ ...editForm, minBookingAmount: Number(e.target.value) })} className="h-8 text-sm w-20 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" /></td>
                          <td className="px-4 py-3"><Input type="number" value={editForm.maxUses ?? c.maxUses} onChange={(e) => setEditForm({ ...editForm, maxUses: Number(e.target.value) })} className="h-8 text-sm w-16 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent" /></td>
                          <td className="px-4 py-3"><DatePicker min={new Date().toISOString().split('T')[0]} value={expiryDay(editForm.expiresAt ?? c.expiresAt)} onChange={(val) => setEditForm({ ...editForm, expiresAt: val })} className="h-8 text-sm" /></td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={saveEdit} disabled={saving}>{saving ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Check className="h-3 w-3 mr-1" />} Save</Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditingCode(null)} aria-label="Cancel edit"><X className="h-3 w-3" /></Button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Badge className="bg-purple-100 text-purple-700 font-mono font-medium tracking-wide">{c.code}</Badge>
                            </div>
                            {c.description && <p className="text-xs text-gray-400 mt-0.5">{c.description}</p>}
                          </td>
                          <td className="px-4 py-3 font-medium">
                            {c.discountType === "percentage" ? `${c.discountValue}%` : `$${c.discountValue}`}
                          </td>
                          <td className="px-4 py-3 text-gray-600">${c.minBookingAmount || 0}</td>
                          <td className="px-4 py-3">
                            <span className="text-gray-900">{c.usedCount || 0}</span>
                            <span className="text-gray-400"> / {c.maxUses ?? "∞"}</span>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="flex items-center gap-2">
                              {c.expiresAt ? (
                                <>
                                  <span className={isExpired(c.expiresAt) ? "text-red-600 line-through font-medium" : "text-gray-600"}>
                                    {formatDate(expiryDay(c.expiresAt))}
                                  </span>
                                  {isExpired(c.expiresAt) && (
                                    <Badge className="bg-red-100 text-red-700 text-[10px]">Expired</Badge>
                                  )}
                                </>
                              ) : (
                                <span className="text-gray-500">No expiry</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setEditingCode(c.code); setEditForm({ ...c }); }}>
                                <Pencil className="h-3 w-3 mr-1" /> Edit
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs text-red-600" onClick={() => deleteCode(c.code)} aria-label={`Delete promo code ${c.code}`}>
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
        )}
      </AdminPageBody>
    </>
  );
}
