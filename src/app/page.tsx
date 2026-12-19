import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Car, Shield, Clock, DollarSign, Star, ArrowRight, Lock, BadgeCheck, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Section, SectionHeading } from "@/components/ui/section";
import { IconWell } from "@/components/ui/icon-well";
import { VehicleCard } from "@/components/public/vehicle-card";
import { HomeReviews } from "@/components/home/home-reviews";
import { fetchPublicReviews, fetchPublicReviewAggregate } from "@/lib/reviews/public-reviews";
import { getServiceSupabase } from "@/lib/db/supabase";
import { generateLocalBusinessSchema } from "@/lib/utils/schema-generators";
import { logger } from "@/lib/utils/logger";
import { SITE_URL } from "@/lib/constants";

export const metadata: Metadata = {
  title: "Premium Car Rental in Jersey City",
  description: "Affordable car rentals in Jersey City, NJ. Book premium vehicles at competitive prices. From compact cars to SUVs, find your perfect ride today.",
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    title: "NextGearAuto - Premium Car Rental in Jersey City",
    description: "Book premium vehicles at competitive prices in Jersey City",
    url: SITE_URL,
    type: "website",
  },
};

interface Vehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  category: string;
  images: string[];
  specs: Record<string, any>;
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

export default async function HomePage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const [homeReviews, reviewAggregate] = await Promise.all([
    fetchPublicReviews(3),
    fetchPublicReviewAggregate(),
  ]);

  // Fetch featured vehicles from Supabase
  const supabase = getServiceSupabase();
  let featuredVehicles: Vehicle[] = [];
  let vehiclesFetchError: string | null = null;

  try {
    // Try with is_published filter first
    const { data, error } = await supabase
      .from("vehicles")
      .select("*")
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .limit(4);

    if (!error && data && data.length > 0) {
      featuredVehicles = data;
    } else {
      // Fallback: fetch without is_published filter (column may not exist yet)
      const { data: fallbackData } = await supabase
        .from("vehicles")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(4);

      if (fallbackData) {
        featuredVehicles = fallbackData;
      } else {
        vehiclesFetchError = "Unable to load featured vehicles";
      }
    }
  } catch (error) {
    logger.error("Failed to fetch featured vehicles:", error);
    vehiclesFetchError = "Unable to load featured vehicles";
  }

  return (
    <>
      <script type="application/ld+json" nonce={nonce} suppressHydrationWarning>
        {JSON.stringify(
          generateLocalBusinessSchema(
            reviewAggregate
              ? {
                  ratingValue: reviewAggregate.ratingValue,
                  reviewCount: reviewAggregate.reviewCount,
                }
              : undefined
          )
        )}
      </script>

      {/* Hero: violet glass panel floating on the ambient backdrop */}
      <section className="page-hero page-hero--home">
        <div className="mx-auto max-w-7xl px-5 pb-8 pt-14 sm:px-10 sm:pb-10 sm:pt-24 lg:px-14">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-white/80">Car rentals in Jersey City, NJ</p>
            <h1 className="mt-3 text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-7xl">
              Your journey starts here.
            </h1>
            <p className="mt-5 max-w-xl text-lg page-hero-subtitle sm:text-xl">
              Clean, well-kept cars from $35 a day, from compact cars to trucks. Pick one and
              book online in minutes.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="bg-white text-violet-ink shadow-[0_8px_24px_-10px_rgba(20,8,48,0.6)] hover:bg-white/90">
                <Link href="/booking">Book a car</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="page-hero-btn-outline border">
                <Link href="/fleet">
                  See the fleet
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
            </div>
          </div>

          <dl className="mt-14 grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-white/20 bg-white/15 sm:mt-20 sm:grid-cols-4">
            {[
              { label: "Vehicles", value: "6+" },
              { label: "Happy customers", value: "100+" },
              { label: "Years in business", value: "1.5" },
              { label: "Starting at", value: "$35/day" },
            ].map((stat) => (
              <div key={stat.label} className="bg-white/[0.06] px-4 py-4 sm:px-5">
                <dt className="text-xs text-white/75 sm:text-sm">{stat.label}</dt>
                <dd className="mt-1 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Featured fleet */}
      <Section>
        <SectionHeading
          title="The fleet"
          description="Every car is inspected and cleaned between rentals."
          action={
            <Button asChild variant="glass">
              <Link href="/fleet">
                All vehicles <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          }
        />
        {vehiclesFetchError && (
          <GlassPanel padding="sm" className="mb-8 text-sm font-medium text-red-700">
            {vehiclesFetchError}
          </GlassPanel>
        )}
        {featuredVehicles.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {featuredVehicles.map((vehicle, index) => (
              <VehicleCard
                key={vehicle.id}
                priority={index < 2}
                vehicle={{
                  id: vehicle.id,
                  year: vehicle.year,
                  make: vehicle.make,
                  model: vehicle.model,
                  category: vehicle.category,
                  imageSrc: vehicle.images?.[0],
                  dailyRate: Number(vehicle.daily_rate) || 0,
                  specs: vehicle.specs,
                }}
              />
            ))}
          </div>
        ) : (
          <GlassPanel padding="lg" className="text-center">
            <Car className="mx-auto mb-3 h-10 w-10 text-violet/50" aria-hidden />
            <p className="font-medium text-ink">No cars are listed right now.</p>
            <p className="mt-1 text-sm text-ink-dim">Check back soon, or call us to ask about availability.</p>
          </GlassPanel>
        )}
      </Section>

      {/* Why rent with us */}
      <Section className="pt-0 sm:pt-0">
        <SectionHeading title="Renting made simple" description="What you get with every Next Gear rental." />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: DollarSign, title: "Clear pricing", desc: "Daily rates with no hidden fees. What you see is what you pay." },
            { icon: Shield, title: "Well-kept cars", desc: "Every vehicle is inspected and cleaned between rentals." },
            { icon: Clock, title: "Book in minutes", desc: "Pick your dates, sign online and get instant confirmation." },
            { icon: Star, title: "Local and friendly", desc: "A Jersey City team that answers the phone and helps you choose." },
          ].map((item) => (
            <GlassPanel key={item.title}>
              <IconWell icon={item.icon} />
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">{item.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{item.desc}</p>
            </GlassPanel>
          ))}
        </div>
      </Section>

      {/* Reviews */}
      <Section className="pt-0 sm:pt-0">
        <SectionHeading title="What renters say" description="Reviews from people who rented with us." />
        <HomeReviews reviews={homeReviews} />
      </Section>

      {/* Trust */}
      <div className="px-4 sm:px-6 lg:px-8">
        <GlassPanel padding="sm" className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-8 gap-y-3 text-sm text-ink-muted">
          {[
            { icon: Lock, label: "Secure payments with Stripe" },
            { icon: Shield, label: "Fully insured vehicles" },
            { icon: BadgeCheck, label: "Licensed and registered" },
            { icon: MapPin, label: "Locally owned in Jersey City" },
          ].map((item) => (
            <span key={item.label} className="flex items-center gap-2">
              <item.icon className="h-4 w-4 text-violet" aria-hidden />
              {item.label}
            </span>
          ))}
        </GlassPanel>
      </div>

      {/* Closing call to action */}
      <Section>
        <GlassPanel material="tint" radius="sheet" padding="lg" className="text-center">
          <h2 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Ready to hit the road?</h2>
          <p className="mx-auto mt-3 max-w-md text-lg text-white/85">Pick a car and book it in a few minutes.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" className="bg-white text-violet-ink hover:bg-white/90">
              <Link href="/booking">Book a car</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="page-hero-btn-outline border">
              <Link href="/fleet">See the fleet</Link>
            </Button>
          </div>
        </GlassPanel>
      </Section>
    </>
  );
}
