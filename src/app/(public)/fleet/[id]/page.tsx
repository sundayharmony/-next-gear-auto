import React, { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Car, Users, Briefcase, Fuel, Gauge, DoorOpen, Settings,
  Calendar, Shield, ArrowLeft, Check, Star
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageContainer } from "@/components/layout/page-container";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { generateProductSchema } from "@/lib/utils/schema-generators";
import { SITE_URL } from "@/lib/constants";
import { getServiceSupabase } from "@/lib/db/supabase";
import { readStoredReviewText } from "@/lib/reviews/review-text";
import extras from "@/data/extras.json";
import { isSellableExtra } from "@/lib/extras-policy";
import { VehicleImageGallery } from "@/components/vehicle-image-gallery";

interface PageProps {
  params: Promise<{ id: string }>;
}

interface VehicleSpecs {
  passengers: number;
  luggage: number;
  transmission: string;
  fuelType: string;
  mpg: number;
  doors: number;
}

interface Vehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  category: string;
  images: string[];
  specs: VehicleSpecs;
  daily_rate: number;
  features: string[];
  is_available: boolean;
  description: string;
  color: string;
  mileage: number;
  license_plate: string;
  vin: string;
  maintenance_status: string;
}

// Helper function to fetch a vehicle by ID from Supabase.
// cache(): generateMetadata and the page share one query per request.
const getVehicleById = cache(async function getVehicleById(id: string): Promise<Vehicle | null> {
  const supabase = getServiceSupabase();
  try {
    const { data, error } = await supabase
      .from("vehicles")
      .select("*")
      .eq("id", id)
      .eq("is_published", true)
      .single();

    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
});

// Helper function to fetch reviews for a vehicle (cached per request)
const getVehicleReviews = cache(async function getVehicleReviews(vehicleId: string): Promise<Array<{ id: string; customerId: string; customerName: string; vehicleId: string; rating: number; text: string; createdAt: string; isVerified: boolean }>> {
  const supabase = getServiceSupabase();
  try {
    const { data, error } = await supabase
      .from("reviews")
      .select("id, customer_id, customer_name, vehicle_id, rating, text, created_at, is_verified, status")
      .eq("vehicle_id", vehicleId)
      .eq("status", "approved")
      .order("created_at", { ascending: false });

    if (error || !data) return [];
    return data.map((r) => ({
      id: String(r.id),
      customerId: String(r.customer_id ?? ""),
      customerName: readStoredReviewText(r.customer_name) || "Guest",
      vehicleId: String(r.vehicle_id ?? vehicleId),
      rating: Number(r.rating) || 0,
      text: readStoredReviewText(r.text),
      createdAt: String(r.created_at ?? ""),
      isVerified: Boolean(r.is_verified),
    }));
  } catch {
    return [];
  }
});

// Fetch all vehicle IDs for static generation
async function getAllVehicleIds(): Promise<string[]> {
  const supabase = getServiceSupabase();
  try {
    const { data, error } = await supabase
      .from("vehicles")
      .select("id")
      .eq("is_published", true);

    if (error || !data) return [];
    return data.map((v) => v.id);
  } catch {
    return [];
  }
}

export async function generateStaticParams() {
  const ids = await getAllVehicleIds();
  return ids.map((id) => ({ id }));
}

export const dynamicParams = true;
export const revalidate = 60;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const vehicle = await getVehicleById(id);
  if (!vehicle) return {};

  const vehicleReviews = await getVehicleReviews(id);
  const avgRating = vehicleReviews && vehicleReviews.length > 0
    ? (vehicleReviews.reduce((sum, r) => sum + (r.rating ?? 0), 0) / vehicleReviews.length).toFixed(1)
    : null;

  const displayName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const specs = vehicle.specs || {};
  const ogImage = Array.isArray(vehicle.images) ? vehicle.images.find(Boolean) : null;
  return {
    title: `${displayName} Rental - $${vehicle.daily_rate}/day`,
    description: `Rent a ${displayName} in Jersey City, NJ. ${specs.passengers ?? "?"} passengers, ${specs.luggage ?? "?"} bags, ${specs.mpg ?? "?"} MPG. Starting at $${vehicle.daily_rate}/day.${avgRating ? ` Rated ${avgRating}/5.` : ""}`,
    alternates: {
      canonical: `${SITE_URL}/fleet/${vehicle.id}`,
    },
    openGraph: {
      title: `${displayName} Rental - $${vehicle.daily_rate}/day`,
      description: `Rent a ${displayName} in Jersey City. ${vehicle.description}`,
      url: `${SITE_URL}/fleet/${vehicle.id}`,
      type: "website",
      ...(ogImage
        ? {
            images: [
              {
                url: ogImage,
                alt: `${displayName} for rent at NextGearAuto`,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: `${displayName} Rental - $${vehicle.daily_rate}/day`,
      description: `Rent a ${displayName} in Jersey City, NJ.`,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

export default async function VehicleDetailPage({ params }: PageProps) {
  const { id } = await params;
  const vehicle = await getVehicleById(id);

  if (!vehicle) {
    notFound();
  }

  const vehicleReviews = await getVehicleReviews(id);
  const avgRating = vehicleReviews && vehicleReviews.length > 0
    ? (vehicleReviews.reduce((sum, r) => sum + (r.rating ?? 0), 0) / vehicleReviews.length).toFixed(1)
    : null;

  // Fetch similar vehicles: same category, excluding current
  const supabase = getServiceSupabase();
  let similarVehicles: Pick<Vehicle, "id" | "year" | "make" | "model" | "images" | "specs" | "daily_rate">[] = [];
  try {
    const { data } = await supabase
      .from("vehicles")
      .select("id, year, make, model, images, specs, daily_rate")
      .eq("category", vehicle.category)
      .eq("is_published", true)
      .eq("is_available", true)
      .neq("id", vehicle.id)
      .limit(3);
    similarVehicles = data || [];
  } catch {
    // If error, similar vehicles will be empty
  }

  const specs = vehicle.specs || {};
  const specRows = [
    { icon: Users, label: "Passengers", value: `${specs.passengers ?? "N/A"} seats` },
    { icon: Briefcase, label: "Luggage", value: `${specs.luggage ?? "N/A"} bags` },
    { icon: Settings, label: "Transmission", value: specs.transmission ?? "N/A" },
    { icon: Fuel, label: "Fuel Type", value: specs.fuelType ?? "N/A" },
    { icon: Gauge, label: "Fuel Economy", value: `${specs.mpg ?? "N/A"} MPG` },
    { icon: DoorOpen, label: "Doors", value: `${specs.doors ?? "N/A"} doors` },
  ];

  const vehicleDisplayName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const productSchema = generateProductSchema({
    id: vehicle.id,
    year: vehicle.year,
    make: vehicle.make,
    model: vehicle.model,
    description: vehicle.description,
    category: vehicle.category,
    dailyRate: vehicle.daily_rate,
    isAvailable: vehicle.is_available,
    image: vehicle.images && vehicle.images.length > 0 ? vehicle.images[0] : undefined,
    avgRating,
    reviewCount: vehicleReviews.length,
  });

  return (
    <>
      <script type="application/ld+json" suppressHydrationWarning>
        {JSON.stringify(productSchema)}
      </script>

      {/* Breadcrumb header */}
      <section className="page-hero page-hero--sm text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[
              { label: "Fleet", href: "/fleet" },
              { label: vehicleDisplayName },
            ]}
          />
          <div className="flex items-start justify-between">
            <div>
              <Badge className="mb-2 bg-violet-500/20 page-hero-subtitle border border-violet-400/30">{vehicle.category}</Badge>
              <h1 className="text-3xl font-bold sm:text-4xl">{vehicleDisplayName}</h1>
              {avgRating && (
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className={`h-4 w-4 ${i < Math.floor(parseFloat(avgRating) || 0) ? "fill-amber-400 text-amber-400" : "text-ink-dim"}`} aria-hidden="true" />
                    ))}
                  </div>
                  <span className="text-sm page-hero-subtitle">{avgRating}/5 ({vehicleReviews.length} reviews)</span>
                </div>
              )}
            </div>
            <div className="text-right hidden sm:block">
              <div className="text-3xl font-bold">${vehicle.daily_rate}</div>
              <div className="page-hero-subtitle text-sm">per day</div>
            </div>
          </div>
        </div>
      </section>

      <PageContainer className="py-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          {/* Main content */}
          <div className="lg:col-span-2 space-y-8">
            {/* Image gallery */}
            {vehicle.images && vehicle.images.length > 0 && (
              <Card>
                <VehicleImageGallery
                  images={vehicle.images || []}
                  alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                />
              </Card>
            )}

            {/* Description */}
            <Card>
              <CardContent className="p-6">
                <h2 className="text-xl font-semibold text-ink mb-3">About This Vehicle</h2>
                <p className="text-ink-muted leading-relaxed">{vehicle.description}</p>
              </CardContent>
            </Card>

            {/* Specifications */}
            <Card>
              <CardContent className="p-6">
                <h2 className="text-xl font-semibold text-ink mb-4">Specifications</h2>
                <div className="grid grid-cols-2 gap-2 sm:gap-4 sm:grid-cols-3">
                  {specRows.map((spec) => (
                    <div key={spec.label} className="flex items-center gap-2 sm:gap-3 rounded-lg bg-fill-subtle p-2 sm:p-3">
                      <div className="flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg bg-violet-100">
                        <spec.icon className="h-5 w-5 text-violet-600" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-xs text-ink-dim">{spec.label}</div>
                        <div className="text-sm font-medium text-ink">{spec.value}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Features */}
            {vehicle.features && vehicle.features.length > 0 && (
              <Card>
                <CardContent className="p-6">
                  <h2 className="text-xl font-semibold text-ink mb-4">Features</h2>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {vehicle.features.map((feature) => (
                      <div key={feature} className="flex items-center gap-2 text-sm text-ink-muted">
                        <Check className="h-4 w-4 shrink-0 text-green-500" aria-hidden="true" />
                        {feature}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Reviews */}
            <Card>
              <CardContent className="p-6">
                <h2 className="text-xl font-semibold text-ink mb-4">Customer Reviews</h2>
                {vehicleReviews.length > 0 ? (
                  <div className="space-y-4">
                    {vehicleReviews.map((review) => (
                      <div key={review.id} className="border-b border-hairline pb-4 last:border-0 last:pb-0">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="flex gap-0.5">
                            {Array.from({ length: review.rating ?? 0 }).map((_, i) => (
                              <Star key={i} className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            ))}
                          </div>
                          <span className="text-sm font-medium text-ink">{review.customerName}</span>
                        </div>
                        <p className="text-sm text-ink-muted">{review.text}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <p className="text-ink-dim mb-2">No reviews yet</p>
                    <p className="text-sm text-ink-dim">Be the first to review this vehicle and help other travelers make informed decisions.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Pricing card */}
            <Card className="sticky top-20 sm:top-24">
              <CardContent className="p-6">
                <h2 className="text-lg font-semibold text-ink mb-4">Pricing</h2>
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-lg bg-violet-50 p-3">
                    <span className="text-sm text-ink-muted">Daily Rate</span>
                    <span className="text-lg font-bold text-violet-600">${vehicle.daily_rate}</span>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-dashed border-hairline p-3 text-xs text-ink-dim">
                  Full payment required at booking. Tax (8%) calculated at checkout.
                </div>

                <Button asChild size="lg" className="w-full mt-6">
                  <Link href={`/booking?vehicleId=${vehicle.id}`}>
                    <Calendar className="h-4 w-4 mr-2" />
                    Reserve This Vehicle
                  </Link>
                </Button>

                <p className="mt-3 text-center text-xs text-ink-dim">Free cancellation up to 24hrs before pickup</p>
              </CardContent>
            </Card>

            {/* Add-ons preview */}
            <Card>
              <CardContent className="p-6">
                <h2 className="text-lg font-semibold text-ink mb-4">Available Add-Ons</h2>
                <div className="space-y-3">
                  {extras.filter(isSellableExtra).map((extra) => (
                    <div key={extra.id} className="flex items-start justify-between">
                      <div className="flex items-start gap-2">
                        <Shield className="h-4 w-4 mt-0.5 text-violet-500" />
                        <div>
                          <div className="text-sm font-medium text-ink">{extra.name}</div>
                          <div className="text-xs text-ink-dim">{extra.description}</div>
                        </div>
                      </div>
                      <div className="text-sm font-medium text-ink-muted whitespace-nowrap ml-2">${extra.pricePerDay}/day</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </PageContainer>

      {/* Similar Vehicles */}
      {similarVehicles.length > 0 && (
        <section className="border-t border-hairline bg-fill-subtle">
          <PageContainer className="py-12">
            <h2 className="text-2xl font-bold text-ink mb-6">Similar Vehicles</h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {similarVehicles.map((sv) => {
                // Ensure sv has all required properties
                if (!sv?.id || !sv?.year || !sv?.make || !sv?.model || typeof sv?.daily_rate !== 'number') {
                  return null;
                }
                return (
                  <Link key={sv.id} href={`/fleet/${sv.id}`}>
                    <Card className="group h-full transition-shadow hover:shadow-md">
                      <div className="aspect-[16/10] rounded-t-xl overflow-hidden bg-gradient-to-br from-violet-50 to-gray-100 flex items-center justify-center">
                        {sv.images && sv.images.length > 0 ? (
                          <img
                            src={sv.images[0]}
                            alt={`${sv.year} ${sv.make} ${sv.model}`}
                            width={600}
                            height={375}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <Car className="h-16 w-16 text-violet-300/70 group-hover:text-violet-400 transition-colors" />
                        )}
                      </div>
                      <CardContent className="p-5">
                        <h3 className="font-semibold text-ink group-hover:text-violet-600 transition-colors">{sv.year} {sv.make} {sv.model}</h3>
                        <div className="mt-2 flex items-center gap-3 text-xs text-ink-dim">
                          <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {sv.specs?.passengers ?? "N/A"}</span>
                          <span className="flex items-center gap-1"><Fuel className="h-3.5 w-3.5" /> {sv.specs?.mpg ?? "N/A"} mpg</span>
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t border-hairline pt-3">
                          <span className="text-xl font-bold text-violet-600">${sv.daily_rate}<span className="text-sm text-ink-dim font-normal">/day</span></span>
                          <Button size="sm" variant="outline">View</Button>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </PageContainer>
        </section>
      )}

      {/* Spacer so the sticky book bar never covers page content on mobile/tablet */}
      <div className="h-20 lg:hidden" aria-hidden="true" />

      {/* Sticky book bar — keeps price + Reserve in thumb reach (sidebar stacks far below on mobile) */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline glass-bar px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_-8px_rgba(124,58,237,0.25)] backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="leading-tight">
            <div className="text-xl font-bold text-violet-600">
              ${vehicle.daily_rate}
              <span className="text-sm font-normal text-ink-dim">/day</span>
            </div>
            {vehicle.is_available ? (
              <span className="text-xs font-medium text-green-600">Available now</span>
            ) : (
              <span className="text-xs font-medium text-red-600">Currently unavailable</span>
            )}
          </div>
          <Button asChild size="lg" className="shrink-0">
            <Link href={`/booking?vehicleId=${vehicle.id}`}>
              <Calendar className="h-4 w-4 mr-2" />
              Reserve
            </Link>
          </Button>
        </div>
      </div>
    </>
  );
}
