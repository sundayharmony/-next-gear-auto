import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Car, Shield, Clock, DollarSign, Star, ArrowRight, Lock, BadgeCheck, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Section, SectionHeading } from "@/components/ui/section";
import { IconWell } from "@/components/ui/icon-well";
import { VehicleCard } from "@/components/public/vehicle-card";
import { VehicleThumbnail } from "@/components/vehicle-thumbnail";
import { HeroDateSearch } from "@/components/home/hero-date-search";
import { HomeReviews } from "@/components/home/home-reviews";
import { fetchPublicReviews, fetchPublicReviewAggregate } from "@/lib/reviews/public-reviews";
import { fetchPublicVehicles } from "@/lib/vehicles/public-vehicles";
import { formatDailyRate, getDailyRateRange } from "@/lib/vehicles/public-price";
import { heroHeadline } from "@/lib/vehicles/hero-headline";
import { generateLocalBusinessSchema } from "@/lib/utils/schema-generators";
import { SITE_URL } from "@/lib/constants";

export const metadata: Metadata = {
  title: { absolute: "NextGearAuto | Premium Car Rental in Jersey City, NJ" },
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

/** The gear from the logo, drawn large and faint behind the hero car. */
const GEAR_PATH =
  "M-18.8 -76.7L-14.9 -98.9L14.9 -98.9L18.8 -76.7A79 79 0 0 1 41.0 -67.5L59.3 -80.5L80.5 -59.3L67.5 -41.0A79 79 0 0 1 76.7 -18.8L98.9 -14.9L98.9 14.9L76.7 18.8A79 79 0 0 1 67.5 41.0L80.5 59.3L59.3 80.5L41.0 67.5A79 79 0 0 1 18.8 76.7L14.9 98.9L-14.9 98.9L-18.8 76.7A79 79 0 0 1 -41.0 67.5L-59.3 80.5L-80.5 59.3L-67.5 41.0A79 79 0 0 1 -76.7 18.8L-98.9 14.9L-98.9 -14.9L-76.7 -18.8A79 79 0 0 1 -67.5 -41.0L-80.5 -59.3L-59.3 -80.5L-41.0 -67.5A79 79 0 0 1 -18.8 -76.7ZM54 0A54 54 0 1 0 -54 0A54 54 0 1 0 54 0Z";

export default async function HomePage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const [homeReviews, reviewAggregate] = await Promise.all([
    fetchPublicReviews(3),
    fetchPublicReviewAggregate(),
  ]);

  // Same rules as /fleet: published cars, else available ones. Never sold or hidden cars.
  const publicVehicles = await fetchPublicVehicles(null, { newestFirst: true });
  const featuredVehicles = publicVehicles.slice(0, 4);
  const rates = getDailyRateRange(publicVehicles);

  // MC's pick for the hero is the Audi; if it is booked out or gone, show another car customers can rent.
  const heroCar =
    publicVehicles.find((v) => v.isAvailable && v.make.toLowerCase() === "audi") ??
    publicVehicles.find((v) => v.isAvailable) ??
    publicVehicles[0];
  // The Audi has a cutout that sits straight on the purple; other cars show their listing photo.
  const heroCutout = heroCar?.make.toLowerCase() === "audi";

  return (
    <>
      <script type="application/ld+json" nonce={nonce} suppressHydrationWarning>
        {JSON.stringify(
          generateLocalBusinessSchema({
            ratingValue: reviewAggregate?.ratingValue,
            reviewCount: reviewAggregate?.reviewCount,
            dailyRates: rates,
          })
        )}
      </script>

      {/* Hero: the featured car on the violet panel, with date search */}
      <section className="page-hero page-hero--home">
        <div className={heroCar ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]" : undefined}>
          <div className="px-5 pb-6 pt-9 sm:px-10 sm:pt-14 lg:flex lg:min-h-[26rem] lg:flex-col xl:min-h-[29rem] lg:justify-center lg:py-12 lg:pl-14 lg:pr-8">
            <p className="text-sm font-medium text-white/80">Car rentals in Jersey City, NJ</p>
            <h1 className="mt-3 text-balance text-[2.35rem] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-5xl xl:text-[3.5rem]">
              {heroHeadline([heroCar, ...publicVehicles].map((v) => v?.make ?? ""))}
            </h1>
            <p className="mt-4 max-w-xl text-lg page-hero-subtitle">
              Clean, well-kept cars{rates ? ` from $${formatDailyRate(rates.min)} a day` : ""}. Pick your dates and book
              online in minutes.
            </p>
          </div>
          {heroCar ? (
            <Link
              href={`/fleet/${heroCar.id}`}
              className="group relative block aspect-[4/3] overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white sm:aspect-[2/1] lg:aspect-auto"
            >
              {heroCutout ? (
                <svg viewBox="-104 -104 208 208" className="page-hero-gear" aria-hidden>
                  <path fillRule="evenodd" d={GEAR_PATH} />
                </svg>
              ) : null}
              <VehicleThumbnail
                src={heroCutout ? "/images/vehicles/audi-a6/cutout.webp" : heroCar.images?.[0]}
                // The label below names the car, so the photo stays silent (no "Audi A6 Audi A6" for screen readers).
                alt=""
                loading="eager"
                priority
                imgClassName={heroCutout ? "object-contain px-3 lg:px-0 lg:pr-6" : "object-[50%_65%]"}
              />
              <span className="absolute bottom-3 right-4 rounded-full bg-[#f7f5fc] sm:right-10 lg:right-14 px-3.5 py-1.5 text-sm font-medium text-[#1c1530] group-hover:bg-white">
                {heroCar.year} {heroCar.make} {heroCar.model}, ${formatDailyRate(heroCar.dailyRate)}/day
              </span>
            </Link>
          ) : null}
        </div>

        <div className="px-4 pb-6 pt-4 sm:px-10 sm:pb-8 sm:pt-6 lg:px-14">
          <HeroDateSearch />
          <ul className="mt-5 flex flex-col gap-2.5 text-sm text-white/85 sm:flex-row sm:flex-wrap sm:justify-between sm:gap-x-8">
            {[
              { icon: Shield, label: "Cleaned and inspected before every rental" },
              { icon: DollarSign, label: "Clear daily rates, no hidden fees" },
              { icon: MapPin, label: "Locally owned in Jersey City" },
            ].map((item) => (
              <li key={item.label} className="flex items-center gap-2">
                <item.icon className="h-4 w-4 shrink-0 text-white" aria-hidden />
                {item.label}
              </li>
            ))}
          </ul>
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
                  dailyRate: vehicle.dailyRate,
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

      {/* Reviews: shown once there are approved ones */}
      {homeReviews.length > 0 ? (
        <Section className="pt-0 sm:pt-0">
          <SectionHeading title="What renters say" description="Reviews from people who rented with us." />
          <HomeReviews reviews={homeReviews} />
        </Section>
      ) : null}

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
          <p className="mx-auto mt-3 max-w-md text-lg text-white">Pick a car and book it in a few minutes.</p>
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
