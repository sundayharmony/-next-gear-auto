"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, DollarSign, LogOut, Loader2, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/context/auth-context";
import { ThemeProvider, useTheme } from "@/lib/context/theme-context";
import { cn } from "@/lib/utils/cn";
import { PageContainer } from "@/components/layout/page-container";
import { SwipeBack } from "@/components/admin/swipe-back";
import { groupNavItems, resolvePageTitle } from "@/lib/admin/panel-navigation";
import { staffPanelIconMap } from "@/lib/admin/staff-panel-icons";
import type { PanelNavItem } from "@/lib/admin/panel-navigation";
import { useStaffMessageUnreadCount } from "@/lib/hooks/use-staff-message-unread-count";
import { userHasRole } from "@/lib/auth/user-roles";
import type { AppRole } from "@/lib/auth/roles";
import { useStaffSessionGuard } from "@/lib/hooks/use-staff-session-guard";
import { StaffPanelConfigProvider } from "@/lib/hooks/use-staff-panel-config";
import { adminPanelConfig, type StaffPanelConfig } from "@/lib/admin/staff-panel-config";
import { QueryProvider } from "@/lib/providers/query-provider";
import { AdminPendingBookingsPlugin } from "@/components/staff/AdminPendingBookingsPlugin";
import { ConfirmProvider } from "@/components/staff/confirm-dialog";

export interface StaffPanelShellProps {
  children: React.ReactNode;
  panelTitle: string;
  navItems: PanelNavItem[];
  requiredRole: AppRole;
  homeHref: string;
  panelConfig?: StaffPanelConfig;
  bottomTabBar?: React.ReactNode;
  /** Admin-only pending booking notification bell + dropdown */
  pendingBookingsNotifications?: boolean;
  useSessionGuard?: boolean;
  messagesHref?: string;
  /** When set, shows this count on `unreadHref` instead of polling staff messages. */
  unreadCount?: number;
  /** Nav href that receives the unread badge (defaults to messagesHref). */
  unreadHref?: string;
}

function StaffPanelShellInner({
  children,
  panelTitle,
  navItems,
  requiredRole,
  homeHref,
  panelConfig = adminPanelConfig,
  bottomTabBar,
  pendingBookingsNotifications = false,
  useSessionGuard = false,
  messagesHref,
  unreadCount,
  unreadHref,
}: StaffPanelShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [loggingOut, setLoggingOut] = useState(false);

  const resolvedMessagesHref = messagesHref ?? `${panelConfig.panelBase}/messages`;
  const resolvedUnreadHref = unreadHref ?? resolvedMessagesHref;
  const onUnreadRoute = pathname.startsWith(resolvedUnreadHref);
  const hasAccess = isAuthenticated && userHasRole(user, requiredRole);
  const staffUnreadMessages = useStaffMessageUnreadCount(
    unreadCount === undefined && hasAccess && !authLoading && !onUnreadRoute
  );
  const badgeUnreadCount = unreadCount ?? staffUnreadMessages;

  useStaffSessionGuard(useSessionGuard && hasAccess && !authLoading);

  const navWithIcons = navItems.map((item) => ({
    ...item,
    icon: staffPanelIconMap[item.iconKey],
  }));

  const navGroups = groupNavItems(navWithIcons);
  const currentTitle = resolvePageTitle(pathname, navItems, homeHref, panelTitle);

  const isActive = (href: string) =>
    href === homeHref ? pathname === homeHref : pathname === href || pathname.startsWith(`${href}/`);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      // logout() clears local state even when the network call fails; always leave the panel.
      router.push("/");
      setLoggingOut(false);
    }
  };

  if (authLoading) {
    return (
      <PageContainer as="main" className="py-16 text-center">
        <Loader2 className="mx-auto h-10 w-10 animate-spin text-purple-600 mb-4" />
        <p className="text-gray-500">Verifying access…</p>
      </PageContainer>
    );
  }

  if (!hasAccess) {
    return (
      <PageContainer as="main" className="py-16 text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Access Denied</h1>
        <p className="text-gray-500 mb-4">
          {isAuthenticated
            ? `Your account does not have ${requiredRole} access.`
            : `Sign in with a ${requiredRole} account to continue.`}
        </p>
        <Button asChild>
          <Link href={`/login?redirect=${encodeURIComponent(pathname)}`}>
            {isAuthenticated ? "Switch account" : "Sign In"}
          </Link>
        </Button>
      </PageContainer>
    );
  }

  return (
    <StaffPanelConfigProvider config={panelConfig}>
      <div
        className={cn(
          "nga-staff-panel-root flex h-dvh min-h-0 flex-col overflow-hidden lg:h-screen lg:flex-row",
          isDark && "admin-dark"
        )}
      >
        {/* Mobile header — safe-area inset is on this bar so the background fills the notch zone */}
        <div className="nga-panel-header relative z-50 shrink-0 border-b border-purple-500/10 pt-[env(safe-area-inset-top,0px)] lg:hidden">
            <div className="flex h-11 items-center justify-between px-3">
              <h1 className="min-w-0 flex-1 truncate pr-2 text-[15px] font-semibold leading-tight text-gray-900 tracking-tight">
                {currentTitle}
              </h1>
              <div className="flex shrink-0 items-center gap-0">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100 active:bg-gray-200 active:scale-90 transition-all"
                  aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                >
                  {isDark ? (
                    <Sun className="h-5 w-5 text-gray-500" />
                  ) : (
                    <Moon className="h-5 w-5 text-gray-500" />
                  )}
                </button>
                {pendingBookingsNotifications ? (
                  <AdminPendingBookingsPlugin enabled={hasAccess} isDark={isDark} variant="mobile" />
                ) : null}
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={handleLogout}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100 active:bg-gray-200 active:scale-90 transition-all disabled:opacity-50"
                  aria-label="Sign out"
                >
                  {loggingOut ? (
                    <Loader2 className="h-5 w-5 text-gray-400 animate-spin" />
                  ) : (
                    <LogOut className="h-5 w-5 text-gray-500" />
                  )}
                </button>
              </div>
            </div>
        </div>

        {/* Desktop sidebar */}
        <div className="hidden lg:block w-64 shrink-0" />
        <aside
          className={cn(
            "fixed z-40 top-0 bottom-0 left-0 w-64 text-white flex-col transition-transform duration-300 ease-in-out hidden lg:flex lg:translate-x-0",
            isDark ? "bg-[#111111] border-r border-[#222222]" : "bg-gray-900"
          )}
        >
          <div className={cn("px-5 py-4 border-b shrink-0", isDark ? "border-[#222222]" : "border-gray-800")}>
            <div className="flex items-center justify-between gap-2">
              <Link href={homeHref} className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-600 text-sm font-bold tracking-tight text-white shadow-sm shadow-purple-900/30">
                  NG
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold leading-tight">{panelTitle}</span>
                  <span className="block truncate text-xs text-gray-400 max-w-[140px]" title={user?.email}>
                    {user?.email}
                  </span>
                </span>
              </Link>
              {pendingBookingsNotifications ? (
                <AdminPendingBookingsPlugin enabled={hasAccess} isDark={isDark} variant="sidebar" />
              ) : null}
            </div>
          </div>

          <nav aria-label={`${panelTitle} navigation`} className="nga-sidebar-nav flex-1 min-h-0 px-3 py-3 overflow-y-auto">
            {navGroups.map((group, groupIndex) => (
              <div key={group.section} className={cn(groupIndex > 0 && "mt-4")}>
                {group.section !== "Overview" ? (
                  <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-500">
                    {group.section}
                  </p>
                ) : null}
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isActive(item.href);
                    const showBadge = item.href === resolvedUnreadHref && badgeUnreadCount > 0;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "group/nav flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400",
                            active
                              ? "bg-purple-600 text-white shadow-sm shadow-purple-900/20"
                              : isDark
                                ? "text-gray-300 hover:bg-[#1a1a1a] hover:text-white"
                                : "text-gray-300 hover:bg-gray-800 hover:text-white"
                          )}
                        >
                          <item.icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              active ? "text-white" : "text-gray-500 group-hover/nav:text-gray-200"
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                          {showBadge ? (
                            <span
                              className={cn(
                                "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold",
                                active ? "bg-white text-purple-700" : "bg-purple-500 text-white"
                              )}
                              aria-label={`${badgeUnreadCount} unread`}
                            >
                              {badgeUnreadCount > 99 ? "99+" : badgeUnreadCount}
                            </span>
                          ) : active ? (
                            <ChevronRight className="ml-auto h-3.5 w-3.5" aria-hidden />
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className={cn("px-3 py-3 border-t space-y-0.5 shrink-0", isDark ? "border-[#222222]" : "border-gray-800")}>
            {requiredRole === "manager" && userHasRole(user, "owner") ? (
              <Link
                href="/owner/finance"
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isDark ? "text-gray-300 hover:bg-[#1a1a1a] hover:text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white"
                )}
              >
                <DollarSign className="h-4.5 w-4.5" />
                Revenue & profit
              </Link>
            ) : null}
            {requiredRole === "owner" && userHasRole(user, "manager") ? (
              <Link
                href="/manager"
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isDark ? "text-gray-300 hover:bg-[#1a1a1a] hover:text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white"
                )}
              >
                <ChevronRight className="h-4.5 w-4.5" />
                Manager panel
              </Link>
            ) : null}
            <button
              type="button"
              onClick={toggleTheme}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isDark ? "text-gray-300 hover:bg-[#1a1a1a] hover:text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white"
              )}
              aria-label="Toggle dark mode"
            >
              {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
              {isDark ? "Light Mode" : "Dark Mode"}
              <span
                className={cn(
                  "ml-auto relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
                  isDark ? "bg-purple-600" : "bg-gray-600"
                )}
              >
                <span
                  className={cn(
                    "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
                    isDark ? "translate-x-4" : "translate-x-0.5"
                  )}
                />
              </span>
            </button>
            <button
              type="button"
              disabled={loggingOut}
              onClick={handleLogout}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
                isDark ? "text-gray-300 hover:bg-[#1a1a1a] hover:text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white"
              )}
            >
              {loggingOut ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <LogOut className="h-4.5 w-4.5" />}
              {loggingOut ? "Signing out…" : "Sign Out"}
            </button>
          </div>
        </aside>

        <main className="nga-staff-scroll flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain pb-[calc(env(safe-area-inset-bottom,0px)+6rem)] lg:pb-0">
          <ConfirmProvider>
            <SwipeBack>{children}</SwipeBack>
          </ConfirmProvider>
        </main>

        {bottomTabBar}
      </div>
    </StaffPanelConfigProvider>
  );
}

export function StaffPanelShell(props: StaffPanelShellProps) {
  return (
    <ThemeProvider>
      <QueryProvider>
        <StaffPanelShellInner {...props} />
      </QueryProvider>
    </ThemeProvider>
  );
}
