"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MoreHorizontal, X, Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/context/theme-context";
import { cn } from "@/lib/utils/cn";
import { useLockBodyScroll } from "@/lib/hooks/use-lock-body-scroll";

export interface StaffTabItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export interface StaffBottomTabBarProps {
  ariaLabel: string;
  homeHref: string;
  primaryTabs: StaffTabItem[];
  moreItems: StaffTabItem[];
  moreGridCols?: 2 | 3;
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
}

export function StaffBottomTabBar({
  ariaLabel,
  homeHref,
  primaryTabs,
  moreItems,
  moreGridCols = 3,
}: StaffBottomTabBarProps) {
  const pathname = usePathname();
  const [showMore, setShowMore] = useState(false);
  const { isDark, toggleTheme } = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  const moreTitleId = useId();

  const isActive = useCallback(
    (href: string) => (href === homeHref ? pathname === homeHref : pathname.startsWith(href)),
    [pathname, homeHref]
  );

  const moreIsActive = moreItems.some((item) => isActive(item.href));
  useLockBodyScroll(showMore);

  useEffect(() => {
    setShowMore(false);
  }, [pathname]);

  useEffect(() => {
    if (!showMore) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShowMore(false);
        return;
      }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const focusable = getFocusable(sheetRef.current);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const timer = window.setTimeout(() => {
      const closeBtn = sheetRef.current?.querySelector<HTMLElement>("button[aria-label='Close menu']");
      closeBtn?.focus();
    }, 50);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(timer);
    };
  }, [showMore]);

  return (
    <>
      {showMore ? (
        <>
          <div
            className="fixed inset-0 z-[89] bg-[rgba(20,12,40,0.22)] backdrop-blur-[6px]"
            onClick={() => setShowMore(false)}
            aria-hidden
          />

          <div
            className="fixed bottom-0 left-0 right-0 z-[90] animate-in slide-in-from-bottom-2"
            role="dialog"
            aria-modal="true"
            aria-labelledby={moreTitleId}
            ref={sheetRef}
          >
            <div className="mx-2 mb-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] flex max-h-[min(72dvh,calc(100dvh-8rem))] flex-col overflow-hidden rounded-[24px] glass-thick">
              <div className="flex shrink-0 items-center justify-between px-4 py-2.5 border-b border-hairline">
                <span id={moreTitleId} className="text-sm font-semibold text-ink">
                  More
                </span>
                <button
                  type="button"
                  onClick={() => setShowMore(false)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-fill hover:bg-fill-strong active:bg-fill-strong transition-colors"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5 text-ink-muted" />
                </button>
              </div>

              <div className="flex shrink-0 items-center justify-between border-b border-hairline px-4 py-3">
                <div className="flex items-center gap-2">
                  {isDark ? <Moon className="h-4 w-4 text-violet-400" /> : <Sun className="h-4 w-4 text-yellow-500" />}
                  <span className="text-sm font-medium text-ink">{isDark ? "Dark Mode" : "Light Mode"}</span>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className={cn(
                    "relative inline-flex h-8 w-12 items-center rounded-full transition-colors",
                    isDark ? "bg-violet-600" : "bg-gray-300"
                  )}
                  aria-label="Toggle dark mode"
                >
                  <span
                    className={cn(
                      "inline-block h-6 w-6 rounded-full surface transition-transform",
                      isDark ? "translate-x-5" : "translate-x-1"
                    )}
                  />
                </button>
              </div>

              <div className="nga-overlay-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className={cn("grid gap-1 p-2", moreGridCols === 2 ? "grid-cols-2" : "grid-cols-3")}>
                  {moreItems.map((item) => {
                    const active = isActive(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        prefetch={false}
                        onClick={() => setShowMore(false)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex min-h-[72px] flex-col items-center justify-center gap-1 py-3 px-2 rounded-xl transition-all active:scale-95",
                          active ? "bg-violet-50 text-violet-ink" : "text-ink-muted hover:bg-fill-subtle active:bg-fill"
                        )}
                      >
                        <item.icon className={cn("h-5 w-5", active && "text-violet-ink")} />
                        {item.badge != null && item.badge > 0 && (
                          <span className="absolute right-3 top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold text-white">
                            {item.badge}
                          </span>
                        )}
                        <span className={cn("text-[11px] font-medium leading-tight text-center", active && "text-violet-ink")}>
                          {item.label}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}

      <nav className="fixed inset-x-0 bottom-0 shrink-0 z-[91] lg:hidden" aria-label={ariaLabel}>
        {/* Floating glass tab bar, inset above the home indicator. */}
        <div className="px-2 pb-[calc(env(safe-area-inset-bottom,0px)+0.375rem)]">
        <div className="glass rounded-[26px]">
          <div className="flex items-stretch justify-around px-1">
            {primaryTabs.map((tab) => {
              const active = isActive(tab.href);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 px-2 min-w-[56px] transition-all active:scale-90",
                    active ? "text-violet-ink" : "text-ink-dim/75"
                  )}
                >
                  <div
                    className={cn(
                      "relative flex items-center justify-center w-7 h-7 rounded-full transition-all",
                      active && "bg-violet-wash"
                    )}
                  >
                    <tab.icon className={cn("h-[22px] w-[22px] transition-all", active && "text-violet-ink")} />
                    {tab.badge != null && tab.badge > 0 && (
                      <span className="absolute -right-1 -top-1 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-violet-600 px-0.5 text-[8px] font-bold text-white">
                        {tab.badge}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-[10px] font-semibold leading-tight transition-colors",
                      active ? "text-violet-ink" : "text-ink-dim/75"
                    )}
                  >
                    {tab.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              aria-expanded={showMore}
              aria-controls={moreTitleId}
              aria-label="More navigation"
              onClick={() => setShowMore(!showMore)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 px-2 min-w-[56px] transition-all active:scale-90",
                moreIsActive || showMore ? "text-violet-ink" : "text-ink-dim/75"
              )}
            >
              <div
                className={cn(
                  "relative flex items-center justify-center w-7 h-7 rounded-full transition-all",
                  (moreIsActive || showMore) && "bg-violet-wash"
                )}
              >
                <MoreHorizontal
                  className={cn("h-[22px] w-[22px] transition-all", (moreIsActive || showMore) && "text-violet-ink")}
                />
              </div>
              <span
                className={cn(
                  "text-[10px] font-semibold leading-tight transition-colors",
                  moreIsActive || showMore ? "text-violet-ink" : "text-ink-dim/75"
                )}
              >
                More
              </span>
            </button>
          </div>
        </div>
      </div>
      </nav>
    </>
  );
}
