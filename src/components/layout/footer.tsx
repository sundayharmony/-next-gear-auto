import React from "react";
import Link from "next/link";
import { Phone, Mail, MapPin } from "lucide-react";
import { CONTACT_INFO, SITE_NAME, NAV_ITEMS } from "@/lib/constants";

const FLEET_LINKS = [
  { href: "/fleet?category=compact", label: "Economy rentals" },
  { href: "/fleet?category=sedan", label: "Sedan rentals" },
  { href: "/fleet?category=suv", label: "SUV rentals" },
  { href: "/fleet?category=truck", label: "Truck rentals" },
  { href: "/fleet", label: "Long-term rentals" },
];

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/faq#rental-agreement", label: "Rental agreement" },
];

const linkClass =
  "rounded text-ink-muted outline-none transition-colors hover:text-violet-ink focus-visible:text-violet-ink focus-visible:outline-2 focus-visible:outline-violet";

function FooterColumn({ title, links }: { title: string; links: readonly { href: string; label: string }[] }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2>
      <ul className="space-y-2 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className={linkClass}>
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer() {
  const currentYear = new Date().getFullYear();
  const tel = CONTACT_INFO.phone.replace(/[^\d+]/g, "");

  return (
    <footer className="mt-12 px-3 sm:px-5">
      <div className="site-footer-sheet mx-auto max-w-7xl px-5 py-12 sm:px-8 lg:px-10">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <Link href="/" className="inline-block" aria-label="Next Gear Auto home">
              <img src="/images/logo-240.webp" srcSet="/images/logo-240.webp 1x, /images/logo-480.webp 2x" width={240} height={104} alt="Next Gear Auto" className="h-11 w-auto" />
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-ink-muted">
              Car rentals in Jersey City, booked online in minutes.
            </p>
          </div>

          <FooterColumn title="Explore" links={NAV_ITEMS} />
          <FooterColumn title="Rentals" links={FLEET_LINKS} />

          <div className="col-span-2 md:col-span-1">
            <h2 className="mb-3 text-sm font-semibold text-ink">Contact</h2>
            <ul className="space-y-3 text-sm text-ink-muted">
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-violet" aria-hidden="true" />
                <address className="not-italic" aria-label="Our location">
                  {CONTACT_INFO.address}
                  <br />
                  {CONTACT_INFO.city}, {CONTACT_INFO.state} {CONTACT_INFO.zip}
                </address>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-violet" aria-hidden="true" />
                <a href={`tel:${tel}`} className={linkClass} aria-label={`Call us: ${CONTACT_INFO.phone}`}>
                  {CONTACT_INFO.phone}
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-violet" aria-hidden="true" />
                <a href={`mailto:${CONTACT_INFO.email}`} className={`${linkClass} break-all`} aria-label={`Email us: ${CONTACT_INFO.email}`}>
                  {CONTACT_INFO.email}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-hairline pt-6 text-xs text-ink-dim sm:flex-row sm:items-center sm:justify-between">
          <p>
            &copy; {currentYear} {SITE_NAME}. All rights reserved.
          </p>
          <div className="flex flex-wrap gap-4">
            {LEGAL_LINKS.map((link) => (
              <Link key={link.href} href={link.href} className={linkClass}>
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
