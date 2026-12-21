"use client";

import { isInService, type OutOfServiceInfo } from "@/lib/vehicles/service-status";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  UserPlus,
  Car,
  Loader2,
  Save,
  ChevronRight,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminCard,
  AdminSection,
  AdminTableWrap,
} from "@/components/admin/admin-shell";
import {
  AdminCardActionBar,
  AdminIconActionButton,
} from "@/components/admin/admin-card-action-bar";
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalHeader,
  ModalTitle,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { useNotification } from "@/lib/context/notification-context";
import { validatePassword, PASSWORD_REQUIREMENTS } from "@/lib/auth/password-policy";
import { formatCurrency } from "@/lib/utils/date-helpers";
import type { OwnerVehicle } from "@/lib/types";
import { COMPANY_OWNED_OWNER_ID } from "@/lib/owner/ownership";
import { EditOwnerModal } from "./components/EditOwnerModal";
import { SendPasswordEmailButton } from "./components/SendPasswordEmailButton";
import { WeeklyOwnerSettlement } from "./components/WeeklyOwnerSettlement";
import { useConfirm } from "@/components/staff/confirm-dialog";

interface AdminOwner {
  id: string;
  name: string;
  email: string;
  phone: string;
  accountActivated?: boolean;
  vehicleCount: number;
  vehicles: OwnerVehicle[];
  lifetimeRevenue: number;
  lifetimePayouts: number;
}
interface AdminVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  outOfService?: OutOfServiceInfo | null;
}

export default function AdminOwnersPage() {
  const confirmAction = useConfirm();
  const { showToast } = useNotification();
  const [owners, setOwners] = useState<AdminOwner[]>([]);
  const [vehicles, setVehicles] = useState<AdminVehicle[]>([]);
  const [vehicleAssignments, setVehicleAssignments] = useState<
    Record<
      string,
      {
        ownerId: string | null;
        isCompanyOwned: boolean;
        ownerPercentage: number;
        monthlyInsurance: number;
      }
    >
  >({});
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editingOwner, setEditingOwner] = useState<AdminOwner | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [supportsCompanyOwned, setSupportsCompanyOwned] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [oRes, vRes] = await Promise.all([
        adminFetch("/api/admin/owners"),
        adminFetch("/api/admin/vehicles"),
      ]);
      const oJson = await oRes.json();
      const vJson = await vRes.json();
      if (oJson.success) {
        setOwners(oJson.data || []);
        setVehicleAssignments(oJson.vehicleAssignments || {});
        setSupportsCompanyOwned(oJson.meta?.supportsCompanyOwned !== false);
      }
      if (vJson.success) setVehicles(vJson.data || []);
    } catch {
      showToast("error", "Load failed", "Could not load owners.");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const removeOwner = async (owner: AdminOwner) => {
    if (
      !(await confirmAction({
        title: `Remove owner access for ${owner.name}?`,
        description: "Their vehicles will be unassigned and they will lose owner portal access.",
        confirmLabel: "Remove owner",
        tone: "danger",
      }))
    ) {
      return;
    }
    setRemovingId(owner.id);
    try {
      const res = await adminFetch(`/api/admin/owners/${encodeURIComponent(owner.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (json.success) {
        showToast("success", "Owner removed", json.message || "Owner access revoked.");
        if (editingOwner?.id === owner.id) setEditingOwner(null);
        await load();
      } else {
        showToast("error", "Remove failed", json.message || "Try again.");
      }
    } catch {
      showToast("error", "Remove failed", "Network error.");
    } finally {
      setRemovingId(null);
    }
  };

  const assignment = useMemo(() => {
    const map = new Map<
      string,
      { ownerId: string; isCompanyOwned: boolean; pct: number; monthlyInsurance: number }
    >();
    for (const [vehicleId, a] of Object.entries(vehicleAssignments)) {
      map.set(vehicleId, {
        ownerId: a.isCompanyOwned ? COMPANY_OWNED_OWNER_ID : (a.ownerId ?? ""),
        isCompanyOwned: a.isCompanyOwned,
        pct: a.ownerPercentage,
        monthlyInsurance: Number(a.monthlyInsurance) || 0,
      });
    }
    return map;
  }, [vehicleAssignments]);

  return (
    <>
      <AdminPageHeader
        title="Owners"
        subtitle="Manage vehicle owners, assignments, and revenue shares"
        backHref="/admin"
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4" /> Add Owner
          </Button>
        }
      />
      <AdminPageBody>
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-violet-600" /></div>
        ) : (
          <>
            <AdminSection title="Owner accounts" description={`${owners.length} owner(s)`}>
              {owners.length === 0 ? (
                <AdminCard><p className="py-6 text-center text-sm text-ink-dim">No owners yet. Add one to get started.</p></AdminCard>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {owners.map((o) => (
                    <AdminCard key={o.id} hover className="group relative p-0 overflow-hidden">
                      <Link
                        href={`/admin/owners/${o.id}`}
                        className="block cursor-pointer p-5 transition-colors hover:bg-violet-50/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-ink group-hover:text-violet-900">
                              {o.name}
                            </p>
                            <p className="truncate text-xs text-ink-dim">{o.email}</p>
                          </div>
                          <ChevronRight
                            className="h-5 w-5 shrink-0 text-gray-300 transition-colors group-hover:text-violet-500"
                            aria-hidden
                          />
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-lg bg-fill-subtle p-2">
                            <p className="flex items-center justify-center gap-1 text-sm font-bold text-ink">
                              <Car className="h-3.5 w-3.5 text-violet-600" />
                              {o.vehicleCount}
                            </p>
                            <p className="text-[11px] text-ink-dim">Vehicles</p>
                          </div>
                          <div className="rounded-lg bg-fill-subtle p-2">
                            <p className="text-sm font-bold text-ink">{formatCurrency(o.lifetimeRevenue)}</p>
                            <p className="text-[11px] text-ink-dim">Revenue</p>
                          </div>
                          <div className="rounded-lg bg-emerald-50 p-2">
                            <p className="text-sm font-bold text-emerald-700">{formatCurrency(o.lifetimePayouts)}</p>
                            <p className="text-[11px] text-ink-dim">Profit</p>
                          </div>
                        </div>
                      </Link>
                      <AdminCardActionBar>
                        <AdminIconActionButton
                          label={`Edit ${o.name}`}
                          onClick={() => setEditingOwner(o)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden />
                        </AdminIconActionButton>
                        <SendPasswordEmailButton
                          userId={o.id}
                          userEmail={o.email}
                          apiPath={`/api/admin/owners/${encodeURIComponent(o.id)}/send-password-email`}
                          accountActivated={o.accountActivated}
                          iconOnly
                        />
                        <AdminIconActionButton
                          label={`Remove ${o.name}`}
                          variant="ghost"
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                          onClick={() => removeOwner(o)}
                          disabled={removingId === o.id}
                        >
                          {removingId === o.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden />
                          )}
                        </AdminIconActionButton>
                      </AdminCardActionBar>
                    </AdminCard>
                  ))}
                </div>
              )}
            </AdminSection>

            {!supportsCompanyOwned && (
              <AdminCard className="mb-4 border-amber-200 bg-amber-50">
                <p className="text-sm text-amber-900">
                  <strong>Database update needed:</strong> “Company owned” cannot be saved until you run{" "}
                  <code className="rounded bg-amber-100 px-1">supabase-company-owned-vehicles.sql</code> in the
                  Supabase SQL Editor. You can still assign vehicles to an owner or leave them unassigned.
                </p>
              </AdminCard>
            )}
            <AdminSection
              title="Weekly payout tracker"
              description="Monday–Sunday revenue after insurance, with a fixed 25% platform fee. Pay owners manually using these totals."
            >
              <WeeklyOwnerSettlement />
            </AdminSection>

            <AdminSection title="Vehicle assignments" description="Assign vehicles to owners, set legacy Owner %, and monthly insurance for weekly payouts.">
              <VehicleAssignments
                vehicles={vehicles.filter(isInService)}
                owners={owners}
                assignment={assignment}
                supportsCompanyOwned={supportsCompanyOwned}
                onSaved={load}
              />
            </AdminSection>
          </>
        )}
      </AdminPageBody>

      <AddOwnerModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={load} />
      <EditOwnerModal
        owner={editingOwner}
        onClose={() => setEditingOwner(null)}
        onSaved={load}
      />
    </>
  );
}

function VehicleAssignments({
  vehicles,
  owners,
  assignment,
  supportsCompanyOwned,
  onSaved,
}: {
  vehicles: AdminVehicle[];
  owners: AdminOwner[];
  assignment: Map<
    string,
    { ownerId: string; isCompanyOwned: boolean; pct: number; monthlyInsurance: number }
  >;
  supportsCompanyOwned: boolean;
  onSaved: () => void;
}) {
  const { showToast } = useNotification();
  const [drafts, setDrafts] = useState<
    Record<string, { ownerId: string; pct: string; insurance: string }>
  >({});
  const [saving, setSaving] = useState(false);

  const getDraft = (vId: string) => {
    if (drafts[vId]) return drafts[vId];
    const a = assignment.get(vId);
    return {
      ownerId: a?.ownerId ?? "",
      pct: String(a?.isCompanyOwned ? 0 : (a?.pct ?? 70)),
      insurance: String(a?.monthlyInsurance ?? 0),
    };
  };

  const setDraft = (
    vId: string,
    patch: Partial<{ ownerId: string; pct: string; insurance: string }>,
  ) => {
    const base = getDraft(vId);
    const next = { ...base, ...patch };
    if (patch.ownerId === COMPANY_OWNED_OWNER_ID) {
      next.pct = "0";
    } else if (patch.ownerId !== undefined && patch.ownerId !== COMPANY_OWNED_OWNER_ID && !patch.ownerId) {
      next.pct = base.pct === "0" ? "70" : base.pct;
    } else if (patch.ownerId && patch.ownerId !== COMPANY_OWNED_OWNER_ID && base.ownerId === COMPANY_OWNED_OWNER_ID) {
      next.pct = "70";
    }
    setDrafts((prev) => ({ ...prev, [vId]: next }));
  };

  const savedFor = (vId: string) => {
    const a = assignment.get(vId);
    return {
      ownerId: a?.isCompanyOwned ? COMPANY_OWNED_OWNER_ID : (a?.ownerId ?? ""),
      pct: a?.isCompanyOwned ? 0 : (a?.pct ?? 70),
      insurance: a?.monthlyInsurance ?? 0,
    };
  };

  const isDirty = (vId: string) => {
    const draft = getDraft(vId);
    const saved = savedFor(vId);
    if (draft.ownerId !== saved.ownerId) return true;
    if (
      draft.ownerId &&
      draft.ownerId !== COMPANY_OWNED_OWNER_ID &&
      Number(draft.pct) !== saved.pct
    ) {
      return true;
    }
    if (Number(draft.insurance) !== saved.insurance) return true;
    return false;
  };

  const dirtyVehicleIds = useMemo(
    () => vehicles.filter((v) => isDirty(v.id)).map((v) => v.id),
    [vehicles, drafts, assignment]
  );

  const saveAll = async () => {
    if (dirtyVehicleIds.length === 0) {
      showToast("info", "No changes", "Update an assignment before saving.");
      return;
    }
    for (const vId of dirtyVehicleIds) {
      const draft = getDraft(vId);
      if (!supportsCompanyOwned && draft.ownerId === COMPANY_OWNED_OWNER_ID) {
        showToast(
          "error",
          "Database update required",
          "Run supabase-company-owned-vehicles.sql in Supabase before using Company owned."
        );
        return;
      }
    }
    setSaving(true);
    try {
      for (const vId of dirtyVehicleIds) {
        const draft = getDraft(vId);
        const res = await adminFetch("/api/admin/owners", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            vehicleId: vId,
            ownerId:
              draft.ownerId === COMPANY_OWNED_OWNER_ID
                ? COMPANY_OWNED_OWNER_ID
                : draft.ownerId || null,
            ownerPercentage:
              draft.ownerId === COMPANY_OWNED_OWNER_ID ? 0 : Number(draft.pct),
            monthlyInsurance: Number(draft.insurance) || 0,
          }),
        });
        const json = await res.json();
        if (!json.success) {
          showToast("error", "Save failed", json.message || "Try again.");
          return;
        }
      }
      showToast("success", "Saved", "Vehicle assignments updated.");
      setDrafts({});
      onSaved();
    } catch {
      showToast("error", "Save failed", "Network error.");
    } finally {
      setSaving(false);
    }
  };

  if (vehicles.length === 0) {
    return <AdminCard><p className="py-6 text-center text-sm text-ink-dim">No vehicles found.</p></AdminCard>;
  }

  return (
    <div className="space-y-4">
      <AdminTableWrap>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-dim">
              <th className="px-4 py-3 font-semibold">Vehicle</th>
              <th className="px-4 py-3 font-semibold">Owner</th>
              <th className="px-4 py-3 font-semibold">Owner %</th>
              <th className="px-4 py-3 font-semibold">Insurance $/mo</th>
            </tr>
          </thead>
          <tbody>
            {vehicles.map((v) => {
              const draft = getDraft(v.id);
              const isCompanyOwned = draft.ownerId === COMPANY_OWNED_OWNER_ID;
              return (
                <tr key={v.id} className="border-b border-hairline">
                  <td className="px-4 py-3 text-ink">{v.year} {v.make} {v.model}</td>
                  <td className="px-4 py-3">
                    <Select
                      value={draft.ownerId}
                      onChange={(e) => setDraft(v.id, { ownerId: e.target.value })}
                      className="min-w-[180px]"
                      disabled={saving}
                    >
                      <option value="">Unassigned</option>
                      {supportsCompanyOwned && (
                        <option value={COMPANY_OWNED_OWNER_ID}>Company owned</option>
                      )}
                      {owners.map((o) => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    {isCompanyOwned ? (
                      <span className="text-sm text-ink-dim">—</span>
                    ) : (
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={draft.pct}
                        onChange={(e) => setDraft(v.id, { pct: e.target.value })}
                        className="w-24"
                        disabled={!draft.ownerId || saving}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={draft.insurance}
                      onChange={(e) => setDraft(v.id, { insurance: e.target.value })}
                      className="w-28"
                      disabled={saving}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </AdminTableWrap>
      <div className="flex justify-end">
        <Button
          onClick={saveAll}
          disabled={saving || dirtyVehicleIds.length === 0}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save assignments
        </Button>
      </div>
    </div>
  );
}

function AddOwnerModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { showToast } = useNotification();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => { setName(""); setEmail(""); setPhone(""); setPassword(""); };

  const submit = async () => {
    if (!name.trim() || !email.trim()) {
      showToast("error", "Missing info", "Name and email are required.");
      return;
    }
    const trimmedPassword = password.trim();
    if (trimmedPassword) {
      const pwCheck = validatePassword(trimmedPassword);
      if (!pwCheck.valid) {
        showToast("error", "Invalid password", pwCheck.message);
        return;
      }
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/owners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone,
          password: trimmedPassword || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        showToast("success", "Owner saved", json.message || "Owner created.");
        reset();
        onCreated();
        onClose();
      } else {
        showToast("error", "Could not save", json.message || "Try again.");
      }
    } catch {
      showToast("error", "Could not save", "Network error.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <ModalContent tier="staff">
        <ModalHeader>
          <ModalTitle>Add Owner</ModalTitle>
          <ModalDescription className="sr-only">
            Create a new owner account or promote an existing customer by email.
          </ModalDescription>
        </ModalHeader>
        <div className="space-y-3">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Owner" />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@example.com" />
          <Input label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input
            label="Password (optional)"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={`Leave blank to let them set it via password reset. If set: ${PASSWORD_REQUIREMENTS}`}
          />
          <p className="text-xs text-ink-dim">
            If the email already exists (including managers), that account is granted owner portal access.
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Save owner</Button>
        </div>
      </ModalContent>
    </Modal>
  );
}

