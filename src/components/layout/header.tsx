"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, X, Phone, User, LogOut, Shield } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { NAV_ITEMS, CONTACT_INFO } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/context/auth-context";
import { getUserRoles } from "@/lib/auth/user-roles";

export function Header() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const panelLinks = (() => {
    const roles = getUserRoles(user);
    const links: { href: string; label: string; staff: boolean }[] = [];
    if (roles.includes("admin")) links.push({ href: "/admin", label: "Admin", staff: true });
    if (roles.includes("manager")) links.push({ href: "/manager", label: "Manager", staff: true });
    if (roles.includes("owner")) links.push({ href: "/owner", label: "Owner", staff: true });
    if (links.length === 0) {
      links.push({
        href: "/account",
        label: (user?.name || "Account").split(" ")[0],
        staff: false,
      });
    }
    return links;
  })();

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileMenuOpen]);

  // Escape closes the mobile menu (focus then returns to the menu button below).
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isMobileMenuOpen]);

  // Return focus to the menu button when the menu closes (not on first render).
  const wasMenuOpen = useRef(false);
  useEffect(() => {
    if (wasMenuOpen.current && !isMobileMenuOpen) {
      menuButtonRef.current?.focus();
    }
    wasMenuOpen.current = isMobileMenuOpen;
  }, [isMobileMenuOpen]);

  return (
    <header className="site-header">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-violet focus:text-white focus:px-4 focus:py-2 focus:rounded-md"
      >
        Skip to main content
      </a>
      <div className="site-header-bar">
      <div className="px-3 sm:px-4">
        <div className="flex h-14 items-center justify-between gap-3 sm:h-16">
          <Link href="/" className="site-logo flex shrink-0 items-center" aria-label="Next Gear Auto home">
            <img src="/images/logo-240.webp" srcSet="/images/logo-240.webp 1x, /images/logo-480.webp 2x" width={240} height={104} alt="Next Gear Auto" className="h-10 w-auto sm:h-11" />
          </Link>

          <nav className="hidden md:flex md:items-center md:gap-0.5" aria-label="Main">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "nav-link px-3 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-violet/40",
                  pathname === item.href && "nav-link--active"
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <a
              href={`tel:${CONTACT_INFO.phone.replace(/[^\d+]/g, "")}`}
              className="site-header-icon-btn hidden items-center gap-2 px-3 py-2 text-sm font-medium lg:inline-flex"
            >
              <Phone className="h-4 w-4" aria-hidden />
              {CONTACT_INFO.phone}
            </a>
            <Button asChild size="sm" className="h-9 px-3 text-xs sm:hidden">
              <Link href="/booking">Book</Link>
            </Button>
            <Button asChild size="sm" className="hidden sm:inline-flex">
              <Link href="/booking">Book Now</Link>
            </Button>
            {!authLoading &&
              (isAuthenticated && user ? (
                <div className="hidden sm:flex items-center gap-2">
                  {panelLinks.map((panelLink) => (
                    <Button asChild key={panelLink.href} variant="glass" size="sm">
                      <Link href={panelLink.href}>
                        {panelLink.staff ? (
                          <Shield className="h-3.5 w-3.5 mr-1" />
                        ) : (
                          <User className="h-3.5 w-3.5 mr-1" />
                        )}{" "}
                        {panelLink.label}
                      </Link>
                    </Button>
                  ))}
                  <Button
                    variant="glass"
                    size="sm"
                    onClick={async () => {
                      setLoggingOut(true);
                      await logout();
                      router.push("/");
                    }}
                    disabled={loggingOut}
                    aria-label="Sign out"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button asChild variant="glass" size="sm" className="hidden sm:inline-flex">
                  <Link href="/login">
                    Sign In
                  </Link>
                </Button>
              ))}
            <button
              ref={menuButtonRef}
              className="site-header-icon-btn p-2.5 md:hidden"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Toggle menu"
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      {isMobileMenuOpen && (
        <nav
          className="site-header-mobile-menu md:hidden mobile-menu-enter"
          aria-label="Mobile navigation"
        >
          <div className="space-y-2 px-4 py-3">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "nav-link block px-3 py-3 text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-violet/40",
                  pathname === item.href && "nav-link--active"
                )}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                {item.label}
              </Link>
            ))}
            <a
              href={`tel:${CONTACT_INFO.phone.replace(/[^\d+]/g, "")}`}
              className="nav-link flex items-center gap-2 px-3 py-3 text-[15px] font-medium"
            >
              <Phone className="h-4 w-4" aria-hidden />
              Call {CONTACT_INFO.phone}
            </a>
            <div className="flex gap-2 border-t border-hairline pt-3">
              <Link href="/booking" className="flex-1" onClick={() => setIsMobileMenuOpen(false)}>
                <Button className="w-full" size="sm">
                  Book Now
                </Button>
              </Link>
              {!authLoading &&
                (isAuthenticated && user ? (
                  <>
                    {panelLinks.map((panelLink) => (
                      <Link
                        key={panelLink.href}
                        href={panelLink.href}
                        className="flex-1"
                        onClick={() => setIsMobileMenuOpen(false)}
                      >
                        <Button variant="glass" className="w-full" size="sm">
                          {panelLink.staff ? (
                            <Shield className="h-3.5 w-3.5 mr-1" />
                          ) : (
                            <User className="h-3.5 w-3.5 mr-1" />
                          )}{" "}
                          {panelLink.label}
                        </Button>
                      </Link>
                    ))}
                  </>
                ) : (
                  <Link href="/login" className="flex-1" onClick={() => setIsMobileMenuOpen(false)}>
                    <Button variant="glass" className="w-full" size="sm">
                      Sign In
                    </Button>
                  </Link>
                ))}
            </div>
          </div>
        </nav>
      )}
      </div>

      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 -z-10 bg-[rgba(20,12,40,0.12)] md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}
    </header>
  );
}
