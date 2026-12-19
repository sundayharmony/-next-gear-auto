"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { XCircle, ArrowLeft, Loader2, Mail, Phone } from "lucide-react";
import { CONTACT_INFO } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/layout/page-container";

function CancelContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("booking_id");

  return (
    <>
      <section className="page-hero page-hero--muted page-hero--lg text-white">
        <div className="mx-auto max-w-5xl px-4 text-center">
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-white/20">
            <XCircle className="h-10 w-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold sm:text-4xl">Payment Not Completed</h1>
          <p className="mt-2 page-hero-subtitle">
            Your payment session was not completed. No charges have been made.
          </p>
        </div>
      </section>

      <PageContainer className="py-8">
        <div className="mx-auto max-w-2xl">
          <Card>
            <CardContent className="p-6 text-center">
              <p className="text-ink-muted mb-2">
                Your booking request is still on hold for you.
              </p>
              {bookingId && (
                <p className="text-sm text-ink-dim/75 mb-6">
                  Booking Reference: {bookingId}
                </p>
              )}

              <div className="rounded-lg bg-blue-50 border border-blue-200 p-4 mb-6 text-left">
                <p className="text-sm text-blue-800">
                  <strong>To finish paying:</strong> open the payment link in the email we sent you. The link
                  works for 24 hours. If it has expired or you need help, call or email us and we&apos;ll send a
                  new one.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <a href={`tel:${CONTACT_INFO.phone.replace(/[^\d+]/g, "")}`} className="w-full sm:w-auto">
                  <Button className="w-full sm:w-auto">
                    <Phone className="h-4 w-4 mr-1" aria-hidden /> Call {CONTACT_INFO.phone}
                  </Button>
                </a>
                <a
                  href={`mailto:${CONTACT_INFO.email}${bookingId ? `?subject=${encodeURIComponent(`Payment link for ${bookingId}`)}` : ""}`}
                  className="w-full sm:w-auto"
                >
                  <Button variant="outline" className="w-full sm:w-auto">
                    <Mail className="h-4 w-4 mr-1" aria-hidden /> Email us
                  </Button>
                </a>
                <Link href="/fleet" className="w-full sm:w-auto">
                  <Button variant="outline" className="w-full sm:w-auto">
                    <ArrowLeft className="h-4 w-4 mr-1" aria-hidden /> Back to Fleet
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </PageContainer>
    </>
  );
}

export default function BookingCancelPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 text-ink-muted animate-spin" />
        </div>
      }
    >
      <CancelContent />
    </Suspense>
  );
}
