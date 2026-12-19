"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Send,
  Car,
  Users,
  Upload,
  Search,
  Loader2,
  CheckSquare,
  Square,
} from "lucide-react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { AdminPageBody, AdminPageHeader } from "@/components/admin/admin-shell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CampaignBodyEditor } from "@/components/admin/campaign-body-editor";
import { AdminStatusBanner } from "@/components/admin/ui-feedback";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import { logger } from "@/lib/utils/logger";
import { getVehicleDisplayName } from "@/lib/types";
import { MARKETING_VEHICLE_MARKER } from "@/lib/email/sanitize-campaign-html";
import { stripRichHtmlToText } from "@/lib/utils/validation";
import { parseApiJsonResponse } from "@/lib/utils/parse-api-json";
import { useConfirm } from "@/components/staff/confirm-dialog";

type RecipientMode = "all" | "selected" | "import";

interface AdminVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  category?: string;
  images: string[];
  dailyRate: number;
  isAvailable: boolean;
  isPublished?: boolean;
}

interface CustomerRow {
  id: string;
  name: string;
  email: string;
}

export default function AdminMarketingPage() {
  const confirmAction = useConfirm();
  const { error, setError, success, setSuccess } = useAutoToast();
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("<p>Hi there,</p><p>We wanted to share an update on vehicles you might like.</p>");
  const [recipientMode, setRecipientMode] = useState<RecipientMode>("all");
  const [importText, setImportText] = useState("");
  const [sending, setSending] = useState(false);

  const [vehicles, setVehicles] = useState<AdminVehicle[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [selectedVehicleIds, setSelectedVehicleIds] = useState<Set<string>>(new Set());

  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());

  const fetchVehicles = useCallback(async () => {
    setVehiclesLoading(true);
    try {
      const res = await adminFetch("/api/admin/vehicles");
      const json = await res.json();
      if (res.ok && json.success) {
        const list = (json.data as AdminVehicle[]).filter((v) => v.isPublished !== false);
        setVehicles(list);
      } else {
        setError(json.message || "Failed to load vehicles");
      }
    } catch (err) {
      logger.error("Marketing: failed to load vehicles", err);
      setError("Failed to load vehicles");
    } finally {
      setVehiclesLoading(false);
    }
  }, [setError]);

  const fetchCustomers = useCallback(async (search: string) => {
    setCustomersLoading(true);
    try {
      const params = new URLSearchParams({ limit: "200" });
      if (search.trim()) params.set("search", search.trim());
      const res = await adminFetch(`/api/admin/customers?${params}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setCustomers(
          (json.data as CustomerRow[]).filter((c) => c.email?.trim()),
        );
      }
    } catch (err) {
      logger.error("Marketing: failed to load customers", err);
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVehicles();
  }, [fetchVehicles]);

  useEffect(() => {
    if (recipientMode !== "selected") return;
    const t = window.setTimeout(() => fetchCustomers(customerSearch), 300);
    return () => clearTimeout(t);
  }, [recipientMode, customerSearch, fetchCustomers]);

  const publishedVehicles = useMemo(
    () => vehicles.filter((v) => v.isPublished !== false),
    [vehicles],
  );

  const toggleVehicle = (id: string) => {
    setSelectedVehicleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCustomer = (id: string) => {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const insertVehiclePlaceholder = () => {
    if (bodyHtml.includes(MARKETING_VEHICLE_MARKER)) {
      setSuccess("Vehicle block already in the email body.");
      return;
    }
    setBodyHtml((prev) => `${prev}<p><br></p>${MARKETING_VEHICLE_MARKER}`);
    setSuccess("Vehicle cards will appear where you inserted them when the email is sent.");
  };

  const selectAllVehicles = () => {
    setSelectedVehicleIds(new Set(publishedVehicles.map((v) => v.id)));
  };

  const clearVehicles = () => setSelectedVehicleIds(new Set());

  const importEmails = useMemo(() => {
    return importText
      .split(/[\n,;]+/)
      .map((e) => e.trim())
      .filter(Boolean);
  }, [importText]);

  const recipientCountEstimate = useMemo(() => {
    if (recipientMode === "all") return "All customers";
    if (recipientMode === "selected") return `${selectedCustomerIds.size} selected`;
    return `${importEmails.length} imported`;
  }, [recipientMode, selectedCustomerIds.size, importEmails.length]);

  const sendCampaign = async () => {
    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      setError("Subject is required");
      return;
    }
    if (!stripRichHtmlToText(bodyHtml).trim()) {
      setError("Email body is required");
      return;
    }
    if (recipientMode === "selected" && selectedCustomerIds.size === 0) {
      setError("Select at least one customer");
      return;
    }
    if (recipientMode === "import" && importEmails.length === 0) {
      setError("Add at least one email address");
      return;
    }

    if (
      !(await confirmAction({
        title: `Send this campaign to ${recipientCountEstimate}?`,
        description: "Emails go out immediately. This cannot be undone.",
        confirmLabel: "Send campaign",
      }))
    ) {
      return;
    }

    setSending(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await adminFetch("/api/admin/marketing/send-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: trimmedSubject,
          bodyHtml,
          vehicleIds: Array.from(selectedVehicleIds),
          recipientMode,
          customerIds: recipientMode === "selected" ? Array.from(selectedCustomerIds) : undefined,
          importEmails: recipientMode === "import" ? importEmails : undefined,
        }),
        timeoutMs: 300000, // 5 minute timeout for campaign sends
      });
      const parsed = await parseApiJsonResponse(res);
      if (!parsed.ok) {
        logger.error("Marketing send failed", { status: res.status, message: parsed.message });
        setError(
          parsed.message.includes("Server error")
            ? `${parsed.message}. Check Vercel logs or SMTP configuration.`
            : parsed.message
        );
        return;
      }
      const json = parsed.data;
      if (res.ok && json.success) {
        const data = json.data as {
          sent?: number;
          failed?: unknown[];
          attempted?: number;
        } | undefined;
        const sent = data?.sent ?? 0;
        const failed = data?.failed;
        const attempted = data?.attempted;
        if (Array.isArray(failed) && failed.length > 0) {
          setError(
            (typeof json.message === "string" ? json.message : null) ||
              `Sent ${sent} of ${attempted}. ${failed.length} failed.`,
          );
        } else {
          setSuccess(
            (typeof json.message === "string" ? json.message : null) ||
              `Campaign sent to ${sent} recipients.`,
          );
        }
      } else {
        setError(
          (typeof json.message === "string" ? json.message : null) ||
            "Failed to send campaign",
        );
      }
    } catch (err) {
      logger.error("Marketing send failed", err);
      setError("Network error — could not send campaign");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <AdminPageHeader
        title="Marketing"
        subtitle="Compose and send email campaigns to customers with optional vehicle highlights."
      />

      <AdminPageBody className="space-y-4 sm:space-y-6">
        {error ? <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} /> : null}
        {success ? (
          <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
        ) : null}

        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <Card>
            <CardContent className="p-3 sm:p-5 space-y-3 sm:space-y-4">
              <h2 className="text-base sm:text-lg font-semibold text-ink dark:text-gray-100">Email</h2>
              <div>
                <label htmlFor="campaign-subject" className="block text-xs sm:text-sm font-medium text-ink-muted dark:text-gray-300 mb-1">
                  Subject
                </label>
                <Input
                  id="campaign-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. New vehicles available this week"
                  maxLength={200}
                  className="text-sm"
                />
              </div>
              <div>
                <label className="block text-xs sm:text-sm font-medium text-ink-muted dark:text-gray-300 mb-1">
                  Body
                </label>
                <CampaignBodyEditor value={bodyHtml} onChange={setBodyHtml} />
                <p className="mt-1.5 sm:mt-2 text-xs text-ink-dim">
                  Use bold, lists, and links. Insert a vehicle block below to place cards in the message.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 sm:p-5 space-y-3 sm:space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-ink dark:text-gray-100 flex items-center gap-1.5 sm:gap-2">
                  <Car className="h-4 w-4 sm:h-5 sm:w-5 text-violet-600" />
                  Vehicles
                </h2>
                <div className="flex gap-1.5 sm:gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={selectAllVehicles} className="text-xs sm:text-sm px-2 sm:px-3">
                    All
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={clearVehicles} className="text-xs sm:text-sm px-2 sm:px-3">
                    Clear
                  </Button>
                </div>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={insertVehiclePlaceholder} className="w-full text-xs sm:text-sm">
                Insert vehicle cards into email
              </Button>
              {vehiclesLoading ? (
                <div className="flex justify-center py-6 sm:py-8">
                  <Loader2 className="h-5 w-5 sm:h-6 sm:w-6 animate-spin text-violet-600" />
                </div>
              ) : publishedVehicles.length === 0 ? (
                <p className="text-xs sm:text-sm text-ink-dim">No published vehicles found.</p>
              ) : (
                <div className="grid gap-2 sm:gap-3 max-h-[280px] sm:max-h-[420px] overflow-y-auto pr-1 sm:grid-cols-2">
                  {publishedVehicles.map((v) => {
                    const selected = selectedVehicleIds.has(v.id);
                    const name = getVehicleDisplayName(v);
                    const thumb = v.images?.[0];
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => toggleVehicle(v.id)}
                        className={`text-left rounded-lg border p-1.5 sm:p-2 transition-colors ${
                          selected
                            ? "border-violet-500 bg-violet-50 dark:bg-violet-950/30"
                            : "border-hairline hover:border-hairline-strong dark:border-gray-700"
                        }`}
                      >
                        <div className="flex gap-1.5 sm:gap-2">
                          <div className="relative h-11 w-16 sm:h-14 sm:w-20 shrink-0 overflow-hidden rounded-md bg-fill">
                            {thumb ? (
                              <Image
                                src={thumb}
                                alt=""
                                fill
                                className="object-cover"
                                sizes="80px"
                                unoptimized={thumb.startsWith("http")}
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-[10px] sm:text-xs text-ink-dim/75">
                                No img
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-xs sm:text-sm truncate">{name}</p>
                            <p className="text-xs sm:text-sm text-violet-700 font-semibold">${v.dailyRate}/day</p>
                            <Badge
                              className={
                                v.isAvailable
                                  ? "bg-green-100 text-green-800 text-[9px] sm:text-[10px] mt-0.5 sm:mt-1"
                                  : "bg-amber-100 text-amber-800 text-[9px] sm:text-[10px] mt-0.5 sm:mt-1"
                              }
                            >
                              {v.isAvailable ? "Available" : "Unavailable"}
                            </Badge>
                          </div>
                          <span className="shrink-0 text-violet-600">
                            {selected ? (
                              <CheckSquare className="h-4 w-4 sm:h-5 sm:w-5" />
                            ) : (
                              <Square className="h-4 w-4 sm:h-5 sm:w-5 text-gray-300" />
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] sm:text-xs text-ink-dim">
                {selectedVehicleIds.size} vehicle{selectedVehicleIds.size === 1 ? "" : "s"} selected for the campaign.
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-3 sm:p-5 space-y-3 sm:space-y-4">
            <h2 className="text-base sm:text-lg font-semibold text-ink dark:text-gray-100 flex items-center gap-1.5 sm:gap-2">
              <Users className="h-4 w-4 sm:h-5 sm:w-5 text-violet-600" />
              Recipients
            </h2>
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {(
                [
                  { mode: "all" as const, label: "All clients" },
                  { mode: "selected" as const, label: "Select clients" },
                  { mode: "import" as const, label: "Import emails" },
                ] as const
              ).map(({ mode, label }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRecipientMode(mode)}
                  className={`rounded-full px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-medium transition-colors ${
                    recipientMode === mode
                      ? "bg-violet-600 text-white"
                      : "bg-fill text-ink-muted hover:bg-fill-strong dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {recipientMode === "selected" && (
              <div className="space-y-2 sm:space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute z-10 left-2.5 sm:left-3 top-1/2 h-3.5 w-3.5 sm:h-4 sm:w-4 -translate-y-1/2 text-ink-dim/75" />
                  <Input
                    className="pl-8 sm:pl-9 text-sm"
                    placeholder="Search by name or email…"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                  />
                </div>
                {customersLoading ? (
                  <div className="flex justify-center py-4 sm:py-6">
                    <Loader2 className="h-5 w-5 sm:h-6 sm:w-6 animate-spin text-violet-600" />
                  </div>
                ) : (
                  <div className="max-h-48 sm:max-h-64 overflow-y-auto rounded-lg border border-hairline dark:border-gray-700 divide-y divide-hairline dark:divide-gray-800">
                    {customers.length === 0 ? (
                      <p className="p-3 sm:p-4 text-xs sm:text-sm text-ink-dim">No customers match your search.</p>
                    ) : (
                      customers.map((c) => {
                        const checked = selectedCustomerIds.has(c.id);
                        return (
                          <label
                            key={c.id}
                            className="flex items-center gap-2 sm:gap-3 px-3 py-2.5 sm:px-4 sm:py-3 cursor-pointer hover:bg-fill-subtle dark:hover:bg-gray-800/50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCustomer(c.id)}
                              className="rounded border-hairline-strong text-violet-600 focus:ring-violet-500 h-3.5 w-3.5 sm:h-4 sm:w-4"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs sm:text-sm font-medium truncate">{c.name || "—"}</span>
                              <span className="block text-[11px] sm:text-xs text-ink-dim truncate">{c.email}</span>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}

            {recipientMode === "import" && (
              <div className="space-y-1.5 sm:space-y-2">
                <label className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-medium text-ink-muted dark:text-gray-300">
                  <Upload className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  One email per line (or comma-separated)
                </label>
                <textarea
                  className="w-full min-h-[100px] sm:min-h-[120px] rounded-lg border border-hairline px-2.5 py-2 sm:px-3 text-xs sm:text-sm dark:border-gray-700 dark:bg-gray-900"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="customer@example.com&#10;another@example.com"
                />
                <p className="text-[11px] sm:text-xs text-ink-dim">{importEmails.length} address(es) detected</p>
              </div>
            )}

            {recipientMode === "all" && (
              <p className="text-xs sm:text-sm text-ink-muted dark:text-ink-dim/75">
                Sends to all customer accounts with a valid email (excludes admin and manager accounts).
                Maximum 300 recipients per campaign.
              </p>
            )}

            <div className="pt-2 border-t border-hairline dark:border-gray-800 flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-2 sm:gap-3">
              <p className="text-xs sm:text-sm text-ink-muted dark:text-ink-dim/75">
                Recipients: <strong>{recipientCountEstimate}</strong>
                {selectedVehicleIds.size > 0 && (
                  <> · Vehicles: <strong>{selectedVehicleIds.size}</strong></>
                )}
              </p>
              <Button
                onClick={sendCampaign}
                disabled={sending}
                className="w-full sm:w-auto bg-violet-600 hover:bg-violet-700"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Send className="h-4 w-4 mr-2" />
                )}
                Send Campaign
              </Button>
            </div>
          </CardContent>
        </Card>
      </AdminPageBody>
    </>
  );
}
