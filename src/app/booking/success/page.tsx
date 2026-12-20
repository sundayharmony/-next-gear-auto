"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Car, Calendar, CreditCard, ArrowRight, FileCheck, Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/layout/page-container";
import { formatDate, formatTime } from "@/lib/utils/date-helpers";
import { logger } from "@/lib/utils/logger";
import { csrfFetch } from "@/lib/utils/csrf-fetch";

interface BookingDetails {
  id: string;
  vehicle_name: string;
  pickup_date: string;
  return_date: string;
  pickup_time?: string;
  return_time?: string;
  total_price: number;
  deposit: number;
  customer_name: string;
  customer_email?: string;
  pickup_location_name?: string;
  return_location_name?: string;
}

function SuccessContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("booking_id");
  const sessionId = searchParams.get("session_id");
  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  // Bumped by "Try Again" so the fetch effect runs again (it only depended on bookingId before,
  // so the retry left the spinner up forever).
  const [fetchAttempt, setFetchAttempt] = useState(0);
  const [agreementStatus, setAgreementStatus] = useState<"idle" | "signing" | "signed" | "error">("idle");

  // If booking_id is missing, show error immediately (fetchBooking handles loading otherwise)
  useEffect(() => {
    if (!bookingId) {
      setLoading(false);
      setFetchError(true);
    }
  }, [bookingId]);

  const handleRetryFetch = () => {
    setFetchError(false);
    setLoading(true);
    setBooking(null);
    setFetchAttempt((n) => n + 1);
  };

  // Submit agreement signatures that were saved to localStorage before Stripe redirect
  // Waits for booking to load so we have the customer_email
  useEffect(() => {
    const controller = new AbortController();

    async function submitAgreementSignatures() {
      if (!bookingId || !booking) return;

      const storageKey = `nga_agreement_sigs_${bookingId}`;
      try {
        if (typeof window === "undefined") return;
        let savedSigs: string | null = null;
        try {
          savedSigs = localStorage.getItem(storageKey);
        } catch {
          // localStorage unavailable (private browsing)
          return;
        }
        if (!savedSigs) return;

        let parsed: unknown;
        try {
          parsed = JSON.parse(savedSigs);
        } catch {
          localStorage.removeItem(storageKey);
          return;
        }

        let signatures: Record<string, unknown> = {};
        let signedName: string | undefined;
        let ackGpsTracking = false;
        let ackPaymentAuthorization = false;

        if (parsed && typeof parsed === "object" && "signatures" in parsed) {
          const bundle = parsed as {
            signatures?: Record<string, unknown>;
            signedName?: string;
            ackGpsTracking?: boolean;
            ackPaymentAuthorization?: boolean;
          };
          signatures = bundle.signatures || {};
          signedName = bundle.signedName;
          ackGpsTracking = Boolean(bundle.ackGpsTracking);
          ackPaymentAuthorization = Boolean(bundle.ackPaymentAuthorization);
        } else if (parsed && typeof parsed === "object") {
          signatures = parsed as Record<string, unknown>;
        }

        const validSigs: Record<string, string> = {};
        for (const [key, val] of Object.entries(signatures)) {
          if (val && typeof val === "string") validSigs[key] = val;
        }

        if (Object.keys(validSigs).length === 0) {
          localStorage.removeItem(storageKey);
          return;
        }

        setAgreementStatus("signing");

        const res = await csrfFetch("/api/rental-agreement/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingId,
            signatures: validSigs,
            customerEmail: booking.customer_email,
            signedName: signedName || booking.customer_name,
            ackGpsTracking,
            ackPaymentAuthorization,
          }),
        });

        const data = await res.json();
        if (res.ok && data.success) {
          setAgreementStatus("signed");
          localStorage.removeItem(storageKey);
        } else {
          logger.error("Agreement sign failed:", data.error || data.message || res.status);
          setAgreementStatus("error");
        }
      } catch (err) {
        logger.error("Failed to submit agreement signatures:", err);
        setAgreementStatus("error");
      }
    }

    submitAgreementSignatures();

    return () => {
      controller.abort();
    };
  }, [bookingId, booking]);

  useEffect(() => {
    async function fetchBooking() {
      if (!bookingId) {
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/bookings?id=${encodeURIComponent(bookingId)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.success && data.data) {
          setBooking(data.data);
        } else {
          setFetchError(true);
        }
      } catch (err) {
        logger.error("Failed to fetch booking:", err);
        setFetchError(true);
      }
      setLoading(false);
    }
    fetchBooking();
  }, [bookingId, fetchAttempt]);

  return (
    <>
      <section className="page-hero page-hero--success page-hero--lg text-white">
        <div className="mx-auto max-w-5xl px-4 text-center">
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-white/20 motion-safe:animate-bounce">
            <Check className="h-10 w-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold sm:text-4xl">Booking Confirmed!</h1>
          <p className="mt-2 text-green-100">
            Your payment was successful and your reservation is confirmed.
          </p>
        </div>
      </section>

      <PageContainer className="py-8">
        <div className="mx-auto max-w-2xl">
          {loading ? (
            <div role="status" className="text-center py-12">
              <Loader2 aria-hidden="true" className="mx-auto h-8 w-8 text-violet-600 animate-spin" />
              <p className="mt-4 text-ink-dim">Loading your booking details...</p>
            </div>
          ) : fetchError ? (
            <Card className="mb-6">
              <CardContent className="p-6 text-center">
                <p className="text-ink-dim mb-2">We couldn&apos;t load your booking details, but your payment was processed successfully.</p>
                <p className="text-sm text-ink-dim">Your booking ID: <span className="font-mono font-bold text-violet-600">{bookingId || "—"}</span></p>
                <p className="text-sm text-ink-dim mt-1">Please save this ID for your records. You can also check your email for a confirmation.</p>
                <Button className="mt-4" onClick={handleRetryFetch} variant="outline">
                  Try Again
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card className="mb-6">
                <CardContent className="p-6">
                  <div className="text-center mb-6">
                    <p className="text-sm text-ink-dim mb-1">Booking ID</p>
                    <p className="text-2xl font-mono font-bold text-violet-600">
                      {bookingId || "—"}
                    </p>
                  </div>

                  {booking && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between py-3 border-b border-hairline">
                        <span className="flex items-center gap-2 text-sm text-ink-dim">
                          <Car className="h-4 w-4" /> Vehicle
                        </span>
                        <span className="text-sm font-medium text-ink">
                          {booking.vehicle_name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-3 border-b border-hairline">
                        <span className="flex items-center gap-2 text-sm text-ink-dim">
                          <Calendar className="h-4 w-4" /> Dates & Times
                        </span>
                        <div className="text-right">
                          <div className="text-xl font-bold">
                            <span className="text-ink">{formatDate(booking.pickup_date)}</span> at <span className="text-violet-600">{booking.pickup_time ? formatTime(booking.pickup_time) : "—"}</span>
                          </div>
                          <div className="text-xl font-bold">
                            <span className="text-ink">{formatDate(booking.return_date)}</span> at <span className="text-violet-600">{booking.return_time ? formatTime(booking.return_time) : "—"}</span>
                          </div>
                        </div>
                      </div>
                      {booking.pickup_location_name && (
                        <div className="flex items-center justify-between py-3 border-b border-hairline">
                          <span className="flex items-center gap-2 text-sm text-ink-dim">
                            <MapPin className="h-4 w-4" /> Location
                          </span>
                          <div className="text-right">
                            <span className="text-sm font-medium text-ink">{booking.pickup_location_name}</span>
                            {booking.return_location_name && booking.return_location_name !== booking.pickup_location_name && (
                              <span className="block text-xs text-ink-dim">Return: {booking.return_location_name}</span>
                            )}
                          </div>
                        </div>
                      )}
                      {/* deposit is the sum of recorded payments (synced by the Stripe webhook), so it
                          reflects credits and extensions; total_price is the full rental total. */}
                      {Number(booking.deposit) > 0 && (
                        <div className="flex items-center justify-between py-3 border-b border-hairline">
                          <span className="flex items-center gap-2 text-sm text-ink-dim">
                            <CreditCard className="h-4 w-4" /> Amount Paid
                          </span>
                          <span className="text-sm font-semibold text-green-700">
                            ${Number(booking.deposit).toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between py-3">
                        <span className="text-sm text-ink-dim">Total</span>
                        <span className="text-lg font-bold text-violet-600">
                          ${(booking.total_price ?? 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="mt-6 rounded-lg bg-violet-50 p-4">
                    <p className="text-sm text-violet-800">
                      <strong>What&apos;s next?</strong> A confirmation email has been sent to your email address.
                      Please bring a valid driver&apos;s license and the credit card used for payment at vehicle pickup.
                    </p>
                  </div>
                </CardContent>
              </Card>

              {/* Rental Agreement Status */}
              {bookingId && agreementStatus !== "idle" && (
                <Card className={`mb-6 ${
                  agreementStatus === "signed" ? "border-green-200 bg-green-50" :
                  agreementStatus === "error" ? "border-red-200 bg-red-50" :
                  "border-violet-200 bg-violet-50"
                }`}>
                  <CardContent className="p-6 text-center">
                    {agreementStatus === "signing" && (
                      <>
                        <Loader2 className="mx-auto h-8 w-8 text-violet-600 mb-2 animate-spin" />
                        <h3 className="text-lg font-semibold text-ink mb-1">
                          Generating Your Rental Agreement...
                        </h3>
                        <p className="text-sm text-ink-dim">
                          Applying your signatures to the rental agreement PDF.
                        </p>
                      </>
                    )}
                    {agreementStatus === "signed" && (
                      <>
                        <FileCheck className="mx-auto h-8 w-8 text-green-600 mb-2" />
                        <h3 className="text-lg font-semibold text-ink mb-1">
                          Rental Agreement Signed!
                        </h3>
                        <p className="text-sm text-ink-dim">
                          Your signed rental agreement has been saved to your booking.
                        </p>
                      </>
                    )}
                    {agreementStatus === "error" && bookingId && (
                      <>
                        <FileCheck className="mx-auto h-8 w-8 text-red-600 mb-2" />
                        <h3 className="text-lg font-semibold text-ink mb-1">
                          Agreement Processing Issue
                        </h3>
                        <p className="text-sm text-ink-dim mb-3">
                          There was an issue generating your signed agreement. Don&apos;t worry — you can sign it later.
                        </p>
                        <Button asChild className="bg-violet-600 hover:bg-violet-700">
                          <Link href={`/booking/agreement/${bookingId}`}>
                            Sign Agreement Now
                            <ArrowRight className="h-4 w-4 ml-2" />
                          </Link>
                        </Button>
                      </>
                    )}
                  </CardContent>
                </Card>
              )}

              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/account">
                    View My Bookings <ArrowRight className="h-4 w-4 ml-1" />
                  </Link>
                </Button>
                <Button asChild variant="outline" className="w-full sm:w-auto">
                  <Link href="/fleet">
                    Browse More Vehicles
                  </Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </PageContainer>
    </>
  );
}

export default function BookingSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 text-violet-600 animate-spin" />
        </div>
      }
    >
      <SuccessContent />
    </Suspense>
  );
}
