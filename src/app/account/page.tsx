"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar, Clock, User,
  Car, Download, XCircle, Star, LogOut, Shield,
  FileText, BarChart3, MapPin, Phone, Mail, RefreshCw, CheckCircle2, ShieldCheck, Loader2, AlertTriangle,
  Gift, Copy, Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { formatYyyyMmDdLocal } from "@/lib/utils/booking-dates";
import { PageContainer } from "@/components/layout/page-container";
import { ReviewForm } from "@/components/review-form";
import { useVehicles } from "@/lib/hooks/useVehicles";
import { cn } from "@/lib/utils/cn";
import { useAuth } from "@/lib/context/auth-context";
import { formatDate, formatTime } from "@/lib/utils/date-helpers";
import { isRevenueStatus } from "@/lib/finance/revenue-status";
import { getBookingDisplayTotal } from "@/lib/utils/recurring-booking";
import { getVehicleDisplayName } from "@/lib/types";
import { logger } from "@/lib/utils/logger";
import { csrfFetch } from "@/lib/utils/csrf-fetch";
import type { Vehicle } from "@/lib/types";
import type { CreditLedgerEntry } from "@/lib/referrals/customer-credits";
import { readApiJson } from "@/lib/utils/read-api-json";

type Tab = "overview" | "upcoming" | "past" | "profile";

interface BookingData {
  id: string;
  vehicle_id: string;
  vehicle_name?: string;
  pickup_date: string;
  return_date: string;
  pickup_time?: string;
  return_time?: string;
  total_price: number;
  /** What a recurring rental has billed so far; total_price is one week's rate. */
  effective_total_price?: number;
  deposit: number;
  status: string;
  created_at: string;
  agreement_signed_at?: string | null;
  signed_name?: string | null;
  id_document_url?: string | null;
  insurance_proof_url?: string | null;
  rental_agreement_url?: string | null;
}

const statusColors: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700 border-yellow-200",
  confirmed: "bg-green-100 text-green-700 border-green-200",
  active: "bg-blue-100 text-blue-700 border-blue-200",
  completed: "bg-fill text-ink-muted border-hairline",
  cancelled: "bg-red-100 text-red-700 border-red-200",
  "no-show": "bg-red-100 text-red-700 border-red-200",
};

export default function AccountPage() {
  const { user, isAuthenticated, isLoading: authLoading, logout, updateProfile } = useAuth();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [bookings, setBookings] = useState<BookingData[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [reviewTarget, setReviewTarget] = useState<{ vehicleId: string; vehicleName: string; bookingId: string } | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState<string | null>(null);
  const [profileForm, setProfileForm] = useState({ name: "", phone: "", dob: "" });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [creditBalance, setCreditBalance] = useState(0);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [referralLoading, setReferralLoading] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  // Fetch vehicles for vehicle name lookup (only when authenticated)
  const { vehicles: hookVehicles } = useVehicles(isAuthenticated);

  useEffect(() => {
    setVehicles(hookVehicles);
  }, [hookVehicles]);

  const fetchBookings = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    setLoadingError(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      // Query by both customer_id and email to catch all bookings
      const params = new URLSearchParams({ customer_email: user.email.toLowerCase().trim(), limit: "200" });
      if (user.id) params.set("customer_id", user.id);
      const res = await fetch(`/api/bookings?${params.toString()}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setBookings(data.data);
      }
    } catch (err) {
      clearTimeout(timeoutId);
      logger.error("Failed to fetch bookings:", err);
      setLoadingError("Failed to load your bookings. Please try again.");
    }
    setLoading(false);
  }, [user?.email, user?.id]);

  useEffect(() => {
    if (isAuthenticated && user) {
      fetchBookings();
    }
  }, [isAuthenticated, user, fetchBookings]);

  const fetchReferral = useCallback(async () => {
    if (!isAuthenticated) return;
    setReferralLoading(true);
    try {
      const res = await fetch("/api/account/referral", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && data.data) {
        setReferralCode(data.data.referralCode ?? null);
        setCreditBalance(Number(data.data.balance ?? 0));
        setCreditLedger(Array.isArray(data.data.ledger) ? data.data.ledger : []);
      }
    } catch (err) {
      logger.error("Failed to fetch referral details:", err);
    } finally {
      setReferralLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && user) {
      fetchReferral();
    }
  }, [isAuthenticated, user, fetchReferral]);

  const handleCopyReferralCode = useCallback(async () => {
    if (!referralCode) return;
    try {
      await navigator.clipboard.writeText(referralCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch (err) {
      logger.error("Failed to copy referral code:", err);
    }
  }, [referralCode]);

  // Initialize profile form when user loads
  useEffect(() => {
    if (user) {
      setProfileForm({ name: user.name || "", phone: user.phone || "", dob: user.dob || "" });
    }
  }, [user]);

  // Derived data — all hooks are above this line
  const upcomingBookings = useMemo(() =>
    bookings.filter((b) =>
      ["pending_approval", "pending", "confirmed", "active"].includes(b.status),
    ),
    [bookings]
  );
  // Requests, cancellations and no-shows aren't rentals and cost nothing.
  const paidBookings = useMemo(() => bookings.filter((b) => isRevenueStatus(b.status)), [bookings]);

  const pastBookings = useMemo(() =>
    bookings.filter((b) => ["completed", "cancelled", "no-show"].includes(b.status)),
    [bookings]
  );

  const getVehicleName = useCallback((vehicleId: string, vehicleName?: string) => {
    if (vehicleName) return vehicleName;
    const found = vehicles.find((veh) => veh.id === vehicleId);
    return found ? getVehicleDisplayName(found) : `Vehicle ${vehicleId}`;
  }, [vehicles]);

  const handleLogout = useCallback(() => {
    logout();
    router.push("/");
  }, [logout, router]);

  const performCancelBooking = useCallback(async (bookingId: string) => {
    setCancelling(bookingId);
    try {
      const res = await csrfFetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, status: "cancelled" }),
      });
      const data = await readApiJson(res);
      // Only the booking owner can cancel their own bookings
      if (res.ok && data.success) {
        setBookings((prev) => prev.map((b) => b.id === bookingId ? { ...b, status: "cancelled" } : b));
        setProfileMsg("Booking cancelled successfully.");
      } else {
        setProfileMsg(data.message || "Failed to cancel booking.");
      }
    } catch (err) {
      logger.error("Cancel error:", err);
      setProfileMsg("Failed to cancel booking. Please try again.");
    } finally {
      setCancelling(null);
      setConfirmingCancel(null);
    }
  }, []);

  const handleCancelBooking = useCallback((bookingId: string) => {
    setConfirmingCancel(bookingId);
  }, []);

  // Auto-clear profile messages after 5 seconds (with proper cleanup)
  useEffect(() => {
    if (!profileMsg) return;
    const timer = setTimeout(() => setProfileMsg(""), 5000);
    return () => clearTimeout(timer);
  }, [profileMsg]);

  const handleSaveProfile = useCallback(async () => {
    if (!user) return;
    setProfileSaving(true);
    setProfileMsg("");
    try {
      const res = await csrfFetch("/api/auth", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, ...profileForm }),
      });
      // Show the server's reason (e.g. invalid date of birth) instead of "Network error".
      const data = await res.json().catch(() => null);
      if (!data) throw new Error(`HTTP ${res.status}`);
      if (res.ok && data.success) {
        setProfileMsg("Profile updated successfully!");
        updateProfile(profileForm);
      } else {
        setProfileMsg(data.message || "Failed to update profile.");
      }
    } catch {
      setProfileMsg("Network error. Please try again.");
    }
    setProfileSaving(false);
  }, [user, profileForm, updateProfile]);

  // ---- EARLY RETURNS (all hooks are above) ----
  // Redirect admins to the admin dashboard — they don't need a customer account page
  if (isAuthenticated && user?.role === "admin") {
    router.push("/admin");
    return null;
  }
  if (
    isAuthenticated &&
    user?.role === "manager" &&
    !(user.roles?.includes("owner") ?? false)
  ) {
    router.push("/manager");
    return null;
  }

  // Wait for auth to finish initialising before deciding what to show
  if (authLoading) {
    return (
      <PageContainer className="py-20">
        <div className="mx-auto max-w-md text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-violet-600 mb-4" />
          <p className="text-ink-dim">Loading your account…</p>
        </div>
      </PageContainer>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <PageContainer className="py-20">
        <div className="mx-auto max-w-md text-center">
          <User className="mx-auto h-16 w-16 text-gray-300 mb-4" />
          <h1 className="text-2xl font-bold text-ink mb-2">Sign In Required</h1>
          <p className="text-ink-dim mb-6">Please sign in to access your account and manage your rentals.</p>
          <Button asChild size="lg">
            <Link href="/login">Sign In</Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  const initials = (user?.name || "User")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((n: string) => n[0] || "")
    .join("")
    .toUpperCase()
    .slice(0, 2) || "U";

  const tabs = [
    { id: "overview" as Tab, label: "Overview", icon: BarChart3 },
    { id: "upcoming" as Tab, label: "Upcoming", icon: Calendar, count: upcomingBookings.length },
    { id: "past" as Tab, label: "Past Rentals", icon: Clock, count: pastBookings.length },
    { id: "profile" as Tab, label: "Profile", icon: User },
  ];

  const LoadingSkeleton = () => (
    <div className="space-y-4">
      {[1, 2].map((i) => (
        <Card key={i}>
          <CardContent className="p-5">
            <div className="animate-pulse space-y-3">
              <div className="flex justify-between">
                <div className="h-5 w-40 rounded bg-fill-strong" />
                <div className="h-5 w-20 rounded bg-fill-strong" />
              </div>
              <div className="h-4 w-64 rounded bg-fill" />
              <div className="flex gap-2">
                <div className="h-8 w-24 rounded bg-fill" />
                <div className="h-8 w-24 rounded bg-fill" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );

  return (
    <>
      <section className="page-hero page-hero--md text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-violet-500/30 text-xl font-bold">
                {initials}
              </div>
              <div>
                <h1 className="text-2xl font-bold">Welcome back, {(user?.name || "User").split(" ")[0]}</h1>
                <p className="page-hero-subtitle">Manage your rentals and account settings</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {user.role === "admin" && (
                <Button asChild size="sm" variant="outline" className="page-hero-btn-outline">
                  <Link href="/admin">
                    <Shield className="h-4 w-4 mr-1" /> Admin Dashboard
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" className="page-hero-btn-outline" onClick={handleLogout}>
                <LogOut className="h-4 w-4 mr-1" /> Sign Out
              </Button>
            </div>
          </div>
        </div>
      </section>

      <PageContainer className="py-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-4">
          {/* Sidebar tabs */}
          <div className="lg:col-span-1">
            <nav className="space-y-1">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-4 py-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 outline-none",
                    activeTab === tab.id
                      ? "bg-violet-50 text-violet-700"
                      : "text-ink-muted hover:bg-fill-subtle"
                  )}
                >
                  <span className="flex items-center gap-2">
                    <tab.icon className="h-4 w-4" />
                    {tab.label}
                  </span>
                  {tab.count !== undefined && (
                    <Badge variant="secondary" className="text-xs">{tab.count}</Badge>
                  )}
                </button>
              ))}
            </nav>
          </div>

          {/* Content */}
          <div className="lg:col-span-3 space-y-4">
            {/* Upcoming */}
            {activeTab === "upcoming" && (
              <>
                <h2 className="text-xl font-semibold text-ink">Upcoming Rentals</h2>
                {loading ? (
                  <LoadingSkeleton />
                ) : loadingError ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <div className="text-red-600 mb-4">
                        <XCircle className="mx-auto h-12 w-12" />
                      </div>
                      <p className="text-red-600 font-medium mb-4">{loadingError}</p>
                      <Button onClick={fetchBookings}>Retry</Button>
                    </CardContent>
                  </Card>
                ) : upcomingBookings.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <Calendar className="mx-auto h-12 w-12 text-gray-300 mb-3" />
                      <p className="text-ink-dim mb-4">No upcoming rentals.</p>
                      <Button asChild><Link href="/fleet">Browse Fleet</Link></Button>
                    </CardContent>
                  </Card>
                ) : (
                  upcomingBookings.map((booking) => (
                    <Card key={booking.id} className="transition-shadow hover:shadow-md">
                      <CardContent className="p-5">
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <h3 className="font-semibold text-ink">
                              {getVehicleName(booking.vehicle_id, booking.vehicle_name)}
                            </h3>
                            <p className="text-xs text-ink-dim mt-0.5">Booking #{booking.id}</p>
                          </div>
                          <Badge className={statusColors[booking.status] || statusColors.pending}>
                            {booking.status}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-sm mb-4">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2 text-ink-dim">
                              <Calendar className="h-4 w-4" />
                              <div>
                                <div className="text-lg font-bold"><span className="text-ink">{formatDate(booking.pickup_date)}</span> at <span className="text-violet-600">{formatTime(booking.pickup_time)}</span></div>
                                <div className="text-lg font-bold">to <span className="text-ink">{formatDate(booking.return_date)}</span> at <span className="text-violet-600">{formatTime(booking.return_time)}</span></div>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-ink-dim">
                            <BarChart3 className="h-4 w-4" />
                            <span className="font-medium text-ink">${booking.total_price}</span>
                          </div>
                        </div>
                        <div className="flex gap-2 flex-wrap">
                          {booking.status === "confirmed" && !booking.agreement_signed_at && (
                            <Button asChild size="sm" variant="outline" className="text-violet-600 hover:bg-violet-50">
                              <Link href={`/booking/agreement/${booking.id}`}>
                                <FileText className="h-3.5 w-3.5 mr-1" /> Sign Agreement
                              </Link>
                            </Button>
                          )}
                          {booking.agreement_signed_at && (
                            <>
                              <Badge className="bg-green-100 text-green-700 border-green-200">Agreement Signed</Badge>
                              {booking.rental_agreement_url && (
                                <Button asChild size="sm" variant="outline" className="text-violet-600 hover:bg-violet-50">
                                  <a href={booking.rental_agreement_url} target="_blank" rel="noopener noreferrer">
                                    <Download className="h-3.5 w-3.5 mr-1" /> View Agreement
                                  </a>
                                </Button>
                              )}
                            </>
                          )}
                          {(booking.status === "pending" || booking.status === "confirmed") && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-600 hover:bg-red-50"
                              disabled={cancelling === booking.id}
                              onClick={() => handleCancelBooking(booking.id)}
                            >
                              {cancelling === booking.id ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                                  Cancelling...
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3.5 w-3.5 mr-1" />
                                  Cancel Booking
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                        {confirmingCancel === booking.id && (
                          <div className="mt-3 flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-sm">
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                            <span className="text-amber-800 flex-1">Cancel this booking? This action cannot be undone.</span>
                            <div className="flex gap-1.5 ml-auto">
                              <button onClick={() => performCancelBooking(booking.id)} className="px-3 py-1 bg-red-600 text-white rounded text-xs font-medium hover:bg-red-700">Yes, Cancel</button>
                              <button onClick={() => setConfirmingCancel(null)} className="px-3 py-1 bg-fill-strong text-ink-muted rounded text-xs font-medium hover:bg-gray-300">No, Keep</button>
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))
                )}
              </>
            )}

            {/* Past Rentals */}
            {activeTab === "past" && (
              <>
                <h2 className="text-xl font-semibold text-ink">Past Rentals</h2>
                {loading ? (
                  <LoadingSkeleton />
                ) : loadingError ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <div className="text-red-600 mb-4">
                        <XCircle className="mx-auto h-12 w-12" />
                      </div>
                      <p className="text-red-600 font-medium mb-4">{loadingError}</p>
                      <Button onClick={fetchBookings}>Retry</Button>
                    </CardContent>
                  </Card>
                ) : pastBookings.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <Clock className="mx-auto h-12 w-12 text-gray-300 mb-3" />
                      <p className="text-ink-dim">No past rentals yet.</p>
                    </CardContent>
                  </Card>
                ) : (
                  pastBookings.map((booking) => {
                    const vehicleName = getVehicleName(booking.vehicle_id, booking.vehicle_name);
                    return (
                      <Card key={booking.id}>
                        <CardContent className="p-5">
                          <div className="flex items-start justify-between mb-3">
                            <div>
                              <h3 className="font-semibold text-ink">{vehicleName}</h3>
                              <p className="text-xs text-ink-dim">Booking #{booking.id}</p>
                            </div>
                            <Badge className={statusColors[booking.status] || statusColors.completed}>
                              {booking.status}
                            </Badge>
                          </div>
                          <div className="flex flex-col gap-2 text-sm mb-3">
                            <div>
                              <div className="text-lg font-bold"><span className="text-ink">{formatDate(booking.pickup_date)}</span> at <span className="text-violet-600">{formatTime(booking.pickup_time)}</span></div>
                              <div className="text-lg font-bold">to <span className="text-ink">{formatDate(booking.return_date)}</span> at <span className="text-violet-600">{formatTime(booking.return_time)}</span></div>
                            </div>
                            <span className="font-medium text-ink">${booking.total_price}</span>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const link = document.createElement("a");
                                link.href = `/api/bookings/receipt?id=${booking.id}`;
                                link.download = `receipt-${booking.id}.pdf`;
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                              }}
                            >
                              <Download className="h-3.5 w-3.5 mr-1" /> Receipt
                            </Button>
                            <Button asChild size="sm" variant="outline" className="text-violet-600 hover:bg-violet-50">
                              <Link href={`/fleet/${booking.vehicle_id}`}>
                                <RefreshCw className="h-3.5 w-3.5 mr-1" /> Book Again
                              </Link>
                            </Button>
                            {booking.status === "completed" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setReviewTarget({
                                    vehicleId: booking.vehicle_id,
                                    vehicleName,
                                    bookingId: booking.id,
                                  })
                                }
                              >
                                <Star className="h-3.5 w-3.5 mr-1" /> Leave Review
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })
                )}

                {/* Review form */}
                {reviewTarget && (
                  <div className="mt-4">
                    <ReviewForm
                      vehicleId={reviewTarget.vehicleId}
                      vehicleName={reviewTarget.vehicleName}
                      bookingId={reviewTarget.bookingId}
                      customerId={user.id}
                      customerName={user.name}
                      onClose={() => setReviewTarget(null)}
                    />
                  </div>
                )}
              </>
            )}

            {/* Profile */}
            {activeTab === "profile" && (
              <>
              <Card>
                <CardContent className="p-6">
                  <h2 className="text-xl font-semibold text-ink mb-6">Profile Settings</h2>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="profile-name" className="mb-1.5 block text-sm font-medium text-ink-muted">Full Name</label>
                        <Input
                          id="profile-name"
                          autoComplete="name"
                          value={profileForm.name}
                          onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                          disabled={profileSaving}
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-email" className="mb-1.5 block text-sm font-medium text-ink-muted">Email</label>
                        <Input id="profile-email" type="email" value={user.email} disabled className="bg-fill-subtle" />
                        <p className="mt-1 text-xs text-ink-dim">Email cannot be changed</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="profile-phone" className="mb-1.5 block text-sm font-medium text-ink-muted">Phone</label>
                        <Input
                          id="profile-phone"
                          type="tel"
                          autoComplete="tel"
                          value={profileForm.phone}
                          onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                          disabled={profileSaving}
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-dob" className="mb-1.5 block text-sm font-medium text-ink-muted">Date of Birth</label>
                        <DatePicker
                          id="profile-dob"
                          max={formatYyyyMmDdLocal(new Date())}
                          value={profileForm.dob}
                          onChange={(val) => setProfileForm((p) => ({ ...p, dob: val }))}
                          disabled={profileSaving}
                        />
                      </div>
                    </div>
                    {profileMsg && (
                      <p className={`text-sm ${profileMsg.includes("success") ? "text-green-600" : "text-red-600"}`}>
                        {profileMsg}
                      </p>
                    )}
                    <div className="flex justify-end">
                      <Button onClick={handleSaveProfile} disabled={profileSaving || (!profileForm.name.trim() && !profileForm.phone.trim() && !profileForm.dob.trim())}>
                        {profileSaving ? (
                          <>
                            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                            Saving...
                          </>
                        ) : (
                          "Save Changes"
                        )}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* My Documents */}
              <Card className="mt-6">
                <CardContent className="p-6">
                  <h2 className="text-xl font-semibold text-ink mb-4">My Documents</h2>
                  <p className="text-sm text-ink-dim mb-4">Documents uploaded during your bookings are stored here for easy access.</p>

                  {(() => {
                    const latestIdDoc = user?.idDocumentUrl || bookings.find((b) => b.id_document_url)?.id_document_url;
                    const latestInsDoc = bookings.find((b) => b.insurance_proof_url)?.insurance_proof_url;
                    const hasAnyDoc = latestIdDoc || latestInsDoc;

                    if (!hasAnyDoc) {
                      return (
                        <div className="text-center py-8 text-ink-dim">
                          <FileText className="mx-auto h-10 w-10 mb-3" />
                          <p className="text-sm">No documents uploaded yet.</p>
                          <p className="text-xs mt-1">Documents will appear here after you complete a booking.</p>
                        </div>
                      );
                    }

                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* ID Document */}
                        <div className={`rounded-xl border-2 p-4 ${latestIdDoc ? "border-green-200 bg-green-50" : "border-hairline bg-fill-subtle"}`}>
                          <div className="flex items-center gap-2 mb-3">
                            <Shield className={`h-5 w-5 ${latestIdDoc ? "text-green-600" : "text-ink-dim"}`} />
                            <span className="font-medium text-ink">Driver&apos;s License</span>
                            {latestIdDoc && <CheckCircle2 className="h-4 w-4 text-green-500 ml-auto" />}
                          </div>
                          {latestIdDoc ? (
                            <a href={latestIdDoc} target="_blank" rel="noopener noreferrer" className="block">
                              <img src={latestIdDoc} alt="Uploaded driver's license document" loading="lazy" className="rounded-lg max-h-32 w-full object-contain surface" />
                              <p className="text-xs text-violet-600 mt-2 font-medium">Click to view full size</p>
                            </a>
                          ) : (
                            <p className="text-xs text-ink-dim italic">Not yet uploaded</p>
                          )}
                        </div>

                        {/* Insurance Proof */}
                        <div className={`rounded-xl border-2 p-4 ${latestInsDoc ? "border-green-200 bg-green-50" : "border-hairline bg-fill-subtle"}`}>
                          <div className="flex items-center gap-2 mb-3">
                            <ShieldCheck className={`h-5 w-5 ${latestInsDoc ? "text-green-600" : "text-ink-dim"}`} />
                            <span className="font-medium text-ink">Insurance Proof</span>
                            {latestInsDoc && <CheckCircle2 className="h-4 w-4 text-green-500 ml-auto" />}
                          </div>
                          {latestInsDoc ? (
                            <a href={latestInsDoc} target="_blank" rel="noopener noreferrer" className="block">
                              <img src={latestInsDoc} alt="Uploaded auto insurance proof document" loading="lazy" className="rounded-lg max-h-32 w-full object-contain surface" />
                              <p className="text-xs text-violet-600 mt-2 font-medium">Click to view full size</p>
                            </a>
                          ) : (
                            <p className="text-xs text-ink-dim italic">Not yet uploaded</p>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
              </>
            )}

            {/* Overview Dashboard */}
            {activeTab === "overview" && (
              <>
                <h2 className="text-xl font-semibold text-ink">Dashboard Overview</h2>

                {/* Quick Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <Card className="focus-visible:ring-2 focus-visible:ring-violet-500" tabIndex={0}>
                    <CardContent className="p-4 text-center">
                      <Calendar className="mx-auto h-6 w-6 text-violet-500 mb-2" />
                      <p className="text-2xl font-bold text-ink">{upcomingBookings.length}</p>
                      <p className="text-xs text-ink-dim">Upcoming</p>
                    </CardContent>
                  </Card>
                  <Card className="focus-visible:ring-2 focus-visible:ring-violet-500" tabIndex={0}>
                    <CardContent className="p-4 text-center">
                      <Clock className="mx-auto h-6 w-6 text-blue-500 mb-2" />
                      <p className="text-2xl font-bold text-ink">{pastBookings.length}</p>
                      <p className="text-xs text-ink-dim">Completed</p>
                    </CardContent>
                  </Card>
                  <Card className="focus-visible:ring-2 focus-visible:ring-violet-500" tabIndex={0}>
                    <CardContent className="p-4 text-center">
                      <Car className="mx-auto h-6 w-6 text-green-500 mb-2" />
                      <p className="text-2xl font-bold text-ink">{paidBookings.length}</p>
                      <p className="text-xs text-ink-dim">Total Rentals</p>
                    </CardContent>
                  </Card>
                  <Card className="focus-visible:ring-2 focus-visible:ring-violet-500" tabIndex={0}>
                    <CardContent className="p-4 text-center">
                      <BarChart3 className="mx-auto h-6 w-6 text-amber-500 mb-2" />
                      <p className="text-2xl font-bold text-ink">
                        ${paidBookings.reduce((sum, b) => sum + getBookingDisplayTotal(b), 0).toFixed(0)}
                      </p>
                      <p className="text-xs text-ink-dim">Total Spent</p>
                    </CardContent>
                  </Card>
                </div>

                <Card className="border-violet-200">
                  <CardContent className="p-5">
                    <h3 className="font-semibold text-ink mb-3 flex items-center gap-2">
                      <Gift className="h-4 w-4 text-violet-600" />
                      Refer Friends & Earn Credit
                    </h3>
                    {referralLoading ? (
                      <div className="flex items-center gap-2 text-sm text-ink-dim">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading referral details…
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <p className="text-sm text-ink-muted">
                          Share your code for 7.5% off a friend&apos;s booking. When they complete their rental, you earn that discount amount as account credit.
                        </p>
                        {referralCode ? (
                          <div className="flex flex-wrap items-center gap-3">
                            <code className="rounded-lg bg-violet-50 px-3 py-2 text-lg font-bold tracking-wide text-violet-700">
                              {referralCode}
                            </code>
                            <Button size="sm" variant="outline" onClick={handleCopyReferralCode}>
                              {codeCopied ? (
                                <>
                                  <Check className="h-4 w-4 mr-1" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-4 w-4 mr-1" /> Copy Code
                                </>
                              )}
                            </Button>
                          </div>
                        ) : (
                          <p className="text-sm text-ink-dim">Your referral code will appear once your account password is set.</p>
                        )}
                        <div className="rounded-lg bg-fill-subtle px-4 py-3">
                          <p className="text-xs uppercase tracking-wide text-ink-dim">Account credit balance</p>
                          <p className="text-2xl font-bold text-ink">${creditBalance.toFixed(2)}</p>
                        </div>
                        {creditLedger.length > 0 && (
                          <div>
                            <p className="text-sm font-medium text-ink-muted mb-2">Recent activity</p>
                            <ul className="space-y-2 text-sm">
                              {creditLedger.slice(0, 5).map((entry) => (
                                <li key={entry.id} className="flex items-center justify-between text-ink-muted">
                                  <span>
                                    {entry.sourceType === "referral_reward" && "Referral reward"}
                                    {entry.sourceType === "booking_redemption" && "Applied to booking"}
                                    {entry.sourceType === "admin_adjustment" && "Account adjustment"}
                                    {entry.sourceBookingId ? ` · ${entry.sourceBookingId}` : ""}
                                  </span>
                                  <span className={entry.amount >= 0 ? "text-green-600 font-medium" : "text-ink font-medium"}>
                                    {entry.amount >= 0 ? "+" : ""}${entry.amount.toFixed(2)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Next Upcoming Rental */}
                {upcomingBookings.length > 0 && (
                  <Card className="border-violet-200 bg-violet-50/50">
                    <CardContent className="p-5">
                      <h3 className="font-semibold text-ink mb-3 flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-violet-600" /> Your Next Rental
                      </h3>
                      {(() => {
                        const next = upcomingBookings[0];
                        return (
                          <div>
                            <div className="flex items-start justify-between mb-2">
                              <div>
                                <p className="font-bold text-lg text-ink">
                                  {getVehicleName(next.vehicle_id, next.vehicle_name)}
                                </p>
                                <p className="text-xs text-ink-dim">Booking #{next.id}</p>
                              </div>
                              <Badge className={statusColors[next.status] || statusColors.pending}>
                                {next.status}
                              </Badge>
                            </div>
                            <div className="text-lg font-bold mb-3">
                              <span className="text-ink">{formatDate(next.pickup_date)}</span> at <span className="text-violet-600">{formatTime(next.pickup_time)}</span> → <span className="text-ink">{formatDate(next.return_date)}</span> at <span className="text-violet-600">{formatTime(next.return_time)}</span>
                            </div>
                            <div className="flex gap-2 items-center">
                              <Button size="sm" variant="outline" onClick={() => setActiveTab("upcoming")}>
                                View Details
                              </Button>
                              {next.status === "confirmed" && !next.agreement_signed_at && (
                                <Button asChild size="sm" variant="outline" className="text-violet-600 hover:bg-violet-50">
                                  <Link href={`/booking/agreement/${next.id}`}>
                                    <FileText className="h-3.5 w-3.5 mr-1" /> Sign Agreement
                                  </Link>
                                </Button>
                              )}
                              {next.agreement_signed_at && (
                                <>
                                  <Badge className="bg-green-100 text-green-700 border-green-200">Agreement Signed</Badge>
                                  {next.rental_agreement_url && (
                                    <Button asChild size="sm" variant="outline" className="text-violet-600 hover:bg-violet-50">
                                      <a href={next.rental_agreement_url} target="_blank" rel="noopener noreferrer">
                                        <Download className="h-3.5 w-3.5 mr-1" /> View Agreement
                                      </a>
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </CardContent>
                  </Card>
                )}

                {/* Quick Actions */}
                <Card>
                  <CardContent className="p-5">
                    <h3 className="font-semibold text-ink mb-4">Quick Actions</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Button asChild variant="outline" className="w-full justify-start gap-2 h-12">
                        <Link href="/fleet">
                          <Car className="h-5 w-5 text-violet-600" />
                          <div className="text-left">
                            <p className="text-sm font-medium">Browse Fleet</p>
                            <p className="text-xs text-ink-dim">Find your next ride</p>
                          </div>
                        </Link>
                      </Button>
                      <Button variant="outline" className="w-full justify-start gap-2 h-12" onClick={() => setActiveTab("profile")}>
                        <User className="h-5 w-5 text-blue-600" />
                        <div className="text-left">
                          <p className="text-sm font-medium">Edit Profile</p>
                          <p className="text-xs text-ink-dim">Update your info</p>
                        </div>
                      </Button>
                      <Button variant="outline" className="w-full justify-start gap-2 h-12" onClick={() => setActiveTab("past")}>
                        <RefreshCw className="h-5 w-5 text-green-600" />
                        <div className="text-left">
                          <p className="text-sm font-medium">Rent Again</p>
                          <p className="text-xs text-ink-dim">View past vehicles</p>
                        </div>
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {/* Contact / Support */}
                <Card>
                  <CardContent className="p-5">
                    <h3 className="font-semibold text-ink mb-3">Need Help?</h3>
                    <div className="flex flex-col sm:flex-row gap-4 text-sm text-ink-muted">
                      <a href="tel:+15514293472" className="flex items-center gap-2 hover:text-violet-600 transition-colors">
                        <Phone className="h-4 w-4" /> Call Us
                      </a>
                      <a href="mailto:contact@rentnextgearauto.com" className="flex items-center gap-2 hover:text-violet-600 transition-colors">
                        <Mail className="h-4 w-4" /> contact@rentnextgearauto.com
                      </a>
                      <a href="https://maps.google.com" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:text-violet-600 transition-colors">
                        <MapPin className="h-4 w-4" /> Visit Us
                      </a>
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      </PageContainer>
    </>
  );
}
