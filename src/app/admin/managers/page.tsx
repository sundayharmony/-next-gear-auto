"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Shield, Plus, RefreshCw, Pencil, Trash2, CheckCircle2, Clock, Car } from "lucide-react";
import { SendPasswordEmailButton } from "@/app/admin/owners/components/SendPasswordEmailButton";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminCard,
  adminSectionTitleClass,
  adminMutedClass,
  adminListItemClass,
} from "@/components/admin/admin-shell";
import {
  AdminListActionBar,
  AdminListActionButton,
} from "@/components/admin/admin-list-action-bar";
import { AdminIconActionButton } from "@/components/admin/admin-card-action-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { parseApiJsonResponse } from "@/lib/utils/parse-api-json";
import { logger } from "@/lib/utils/logger";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import { AdminStatusBanner, AdminEmptyState } from "@/components/admin/ui-feedback";
import { useConfirm } from "@/components/staff/confirm-dialog";
interface ManagerRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  manager_access_enabled: boolean;
  manager_access_granted_at?: string | null;
  manager_access_revoked_at?: string | null;
  account_activated: boolean;
  has_owner_access?: boolean;
}

function apiMessage(data: Record<string, unknown>, fallback: string): string {
  return typeof data.message === "string" ? data.message : fallback;
}

export default function AdminManagersPage() {
  const confirmAction = useConfirm();
  const [managers, setManagers] = useState<ManagerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [grantingOwnerId, setGrantingOwnerId] = useState<string | null>(null);
  const [supportsDualRole, setSupportsDualRole] = useState(true);
  const [dualRoleMigrationHint, setDualRoleMigrationHint] = useState<string | null>(null);
  const { error, setError, success, setSuccess } = useAutoToast();
  const [form, setForm] = useState({ name: "", email: "", phone: "" });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", email: "", phone: "" });

  const fetchManagers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/api/admin/managers");
      const parsed = await parseApiJsonResponse(res);
      if (!parsed.ok) {
        setError(parsed.message);
        return;
      }
      const json = parsed.data;
      if (res.ok && json.success) {
        setManagers((json.data as ManagerRow[]) || []);
        const meta = json.meta as { supportsDualRole?: boolean; dualRoleMigrationHint?: string | null } | undefined;
        setSupportsDualRole(meta?.supportsDualRole !== false);
        setDualRoleMigrationHint(meta?.dualRoleMigrationHint ?? null);
      } else {
        setError(apiMessage(json, "Failed to load managers."));
      }
    } catch (error) {
      logger.error("Failed to fetch managers:", error);
      setError("Failed to load managers.");
    } finally {
      setLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    fetchManagers();
  }, [fetchManagers]);

  const startEdit = (m: ManagerRow) => {
    setEditingId(m.id);
    setEditForm({
      name: m.name || "",
      email: m.email || "",
      phone: m.phone || "",
    });
    setError(null);
    setSuccess(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const saveEdit = useCallback(async () => {
    if (!editingId) return;
    if (!editForm.name.trim() || !editForm.email.trim()) {
      setError("Name and email are required.");
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminFetch(`/api/admin/managers/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          email: editForm.email.trim().toLowerCase(),
          phone: editForm.phone.trim(),
        }),
      });
      const parsed = await parseApiJsonResponse(res);
      if (!parsed.ok) {
        setError(parsed.message);
        return;
      }
      const json = parsed.data;
      if (res.ok && json.success) {
        setSuccess("Manager updated.");
        setEditingId(null);
        await fetchManagers();
      } else {
        setError(apiMessage(json, "Failed to update manager."));
      }
    } catch (error) {
      logger.error("Failed to update manager:", error);
      setError("Failed to update manager.");
    } finally {
      setSaving(false);
    }
  }, [editingId, editForm, fetchManagers, setError, setSuccess]);

  const createManager = useCallback(async () => {
    if (!form.name || !form.email) {
      setError("Name and email are required.");
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminFetch("/api/admin/managers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const parsed = await parseApiJsonResponse(res);
      if (!parsed.ok) {
        setError(parsed.message);
        return;
      }
      const json = parsed.data;
      if (res.ok && json.success) {
        setSuccess(apiMessage(json, "Manager access created."));
        setForm({ name: "", email: "", phone: "" });
        await fetchManagers();
      } else {
        setError(apiMessage(json, "Failed to create manager."));
      }
    } catch (error) {
      logger.error("Failed to create manager:", error);
      setError("Failed to create manager.");
    } finally {
      setSaving(false);
    }
  }, [fetchManagers, form, setError, setSuccess]);

  const grantOwnerAccess = useCallback(
    async (managerId: string, name: string) => {
      setGrantingOwnerId(managerId);
      setError(null);
      setSuccess(null);
      try {
        const res = await adminFetch(
          `/api/admin/managers/${encodeURIComponent(managerId)}/grant-owner-access`,
          { method: "POST" }
        );
        const parsed = await parseApiJsonResponse(res);
        if (!parsed.ok) {
          setError(parsed.message);
          return;
        }
        const json = parsed.data;
        if (res.ok && json.success) {
          setSuccess(apiMessage(json, `${name} can now access the owner panel.`));
          await fetchManagers();
        } else {
          setError(apiMessage(json, "Failed to grant owner access."));
        }
      } catch (err) {
        logger.error("Failed to grant owner access:", err);
        setError("Failed to grant owner access.");
      } finally {
        setGrantingOwnerId(null);
      }
    },
    [fetchManagers, setError, setSuccess]
  );

  const removeManager = useCallback(
    async (managerId: string, email: string) => {
      if (
        !(await confirmAction({
          title: `Remove manager access for ${email}?`,
          description: "Their account will become a regular customer and they will lose manager panel access.",
          confirmLabel: "Remove access",
          tone: "danger",
        }))
      ) {
        return;
      }
      setRemovingId(managerId);
      setError(null);
      setSuccess(null);
      try {
        const res = await adminFetch(`/api/admin/managers/${managerId}`, { method: "DELETE" });
        const parsed = await parseApiJsonResponse(res);
        if (!parsed.ok) {
          setError(parsed.message);
          return;
        }
        const json = parsed.data;
        if (res.ok && json.success) {
          setSuccess(apiMessage(json, "Manager removed."));
          if (editingId === managerId) setEditingId(null);
          await fetchManagers();
        } else {
          setError(apiMessage(json, "Failed to remove manager."));
        }
      } catch (error) {
        logger.error("Failed to remove manager:", error);
        setError("Failed to remove manager.");
      } finally {
        setRemovingId(null);
      }
    },
    [confirmAction, fetchManagers, editingId, setError, setSuccess]
  );

  return (
    <>
      <AdminPageHeader
        title="Managers"
        subtitle="Add, edit, or remove manager accounts. Activation means they have set a password and can sign in."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="page-hero-btn-outline hidden sm:inline-flex"
            onClick={fetchManagers}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
          </Button>
        }
      />

      <AdminPageBody>
        {error ? <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} /> : null}
        {success ? <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} /> : null}
        {!supportsDualRole && dualRoleMigrationHint ? (
          <AdminCard className="mb-4 border-amber-200 bg-amber-50">
            <p className="text-sm text-amber-900">
              <strong>Database update needed:</strong> {dualRoleMigrationHint}
            </p>
          </AdminCard>
        ) : null}

        <AdminCard>
            <h2 className={`${adminSectionTitleClass} mb-4 flex items-center gap-2`}>
              <Plus className="h-4 w-4 text-violet-600" /> Add manager
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <Input
                placeholder="Name"
                aria-label="Name"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              />
              <Input
                type="email"
                placeholder="Email"
                aria-label="Email"
                value={form.email}
                onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              />
              <Input
                placeholder="Phone (optional)"
                aria-label="Phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              />
              <Button onClick={createManager} disabled={saving}>
                {saving && !editingId ? "Saving…" : "Create"}
              </Button>
            </div>
          </AdminCard>

        <AdminCard>
            <h2 className={`${adminSectionTitleClass} mb-4 flex items-center gap-2`}>
              <Shield className="h-4 w-4 text-violet-600" /> Current managers
            </h2>
            {loading ? (
              <div className="text-center py-8">
                <RefreshCw className="h-6 w-6 animate-spin text-violet-600 mx-auto" />
              </div>
            ) : managers.length === 0 ? (
              <AdminEmptyState
                title="No manager accounts yet"
                description="Add your first manager above to grant panel access."
              />
            ) : (
              <div className="space-y-3">
                {managers.map((manager) => (
                  <div key={manager.id} className={adminListItemClass}>
                    {editingId === manager.id ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <Input
                            placeholder="Name"
                            aria-label="Name"
                            value={editForm.name}
                            onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
                          />
                          <Input
                            type="email"
                            placeholder="Email"
                            aria-label="Email"
                            value={editForm.email}
                            onChange={(e) => setEditForm((prev) => ({ ...prev, email: e.target.value }))}
                          />
                          <Input
                            placeholder="Phone"
                            aria-label="Phone"
                            type="tel"
                            value={editForm.phone}
                            onChange={(e) => setEditForm((prev) => ({ ...prev, phone: e.target.value }))}
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" onClick={saveEdit} disabled={saving}>
                            {saving ? "Saving…" : "Save"}
                          </Button>
                          <Button size="sm" variant="outline" type="button" onClick={cancelEdit} disabled={saving}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-ink capitalize">{manager.name}</p>
                            {manager.account_activated ? (
                              <Badge className="bg-green-100 text-green-800 border-green-200">
                                <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden />
                                Activated
                              </Badge>
                            ) : (
                              <Badge className="bg-amber-100 text-amber-900 border-amber-200">
                                <Clock className="h-3 w-3 mr-1" aria-hidden />
                                Pending activation
                              </Badge>
                            )}
                            {manager.has_owner_access ? (
                              <Badge className="bg-violet-100 text-violet-900 border-violet-200">
                                <Car className="h-3 w-3 mr-1" aria-hidden />
                                Also owner
                              </Badge>
                            ) : null}
                          </div>
                          <p className={`${adminMutedClass} truncate`}>{manager.email}</p>
                          {!manager.account_activated ? (
                            <p className="text-xs text-amber-700 mt-1">
                              Has not set a password yet — send a setup email below.
                            </p>
                          ) : null}
                          {manager.phone ? (
                            <p className="text-sm text-ink-muted mt-0.5">{manager.phone}</p>
                          ) : (
                            <p className="text-xs text-ink-dim mt-0.5">No phone on file</p>
                          )}
                        </div>
                        <AdminListActionBar>
                          <SendPasswordEmailButton
                            userId={manager.id}
                            userEmail={manager.email}
                            apiPath={`/api/admin/managers/${encodeURIComponent(manager.id)}/send-password-email`}
                            accountActivated={manager.account_activated}
                            iconOnly
                          />
                          <AdminIconActionButton
                            label={`Edit ${manager.name}`}
                            className="border-hairline-strong text-ink-muted hover:bg-fill sm:w-auto"
                            onClick={() => startEdit(manager)}
                          >
                            <Pencil className="h-4 w-4" aria-hidden />
                          </AdminIconActionButton>
                          {!manager.has_owner_access ? (
                            <AdminListActionButton
                              variant="secondary"
                              className="col-span-2 sm:col-span-1"
                              onClick={() => grantOwnerAccess(manager.id, manager.name)}
                              disabled={!supportsDualRole || grantingOwnerId === manager.id}
                            >
                              {grantingOwnerId === manager.id ? (
                                "Granting…"
                              ) : (
                                <>
                                  <Car className="h-4 w-4 shrink-0" aria-hidden />
                                  <span className="truncate">Make owner</span>
                                </>
                              )}
                            </AdminListActionButton>
                          ) : null}
                          <AdminListActionButton
                            variant="outline"
                            className="col-span-2 text-red-700 border-red-300 hover:bg-red-50 sm:col-span-1"
                            onClick={() => removeManager(manager.id, manager.email)}
                            disabled={removingId === manager.id}
                          >
                            {removingId === manager.id ? (
                              "Removing…"
                            ) : (
                              <>
                                <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
                                <span className="truncate">Remove</span>
                              </>
                            )}
                          </AdminListActionButton>
                        </AdminListActionBar>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </AdminCard>
      </AdminPageBody>
    </>
  );
}
