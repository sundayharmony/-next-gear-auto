import { getAdminFeatures, getManagerFeatures } from "@/lib/admin/panel-registry";

export type PanelIconKey =
  | "dashboard"
  | "calendarDays"
  | "calendar"
  | "car"
  | "shieldBan"
  | "wrench"
  | "mapPin"
  | "dollarSign"
  | "ticket"
  | "users"
  | "tag"
  | "star"
  | "instagram"
  | "clipboard"
  | "messageSquare"
  | "megaphone"
  | "fileText"
  | "bell"
  | "userCog"
  | "handshake"
  | "calendarSync"
  | "scanLine"
  | "fileSignature";

/** Sidebar sections — keeps ~20 destinations scannable instead of one long list. */
export type PanelNavSection = "Overview" | "Operations" | "Fleet" | "People" | "Finance" | "Growth" | "Settings";

export const PANEL_NAV_SECTION_ORDER: PanelNavSection[] = [
  "Overview",
  "Operations",
  "Fleet",
  "People",
  "Finance",
  "Growth",
  "Settings",
];

const sectionMap: Record<string, PanelNavSection> = {
  dashboard: "Overview",
  bookings: "Operations",
  calendar: "Operations",
  blockedDates: "Operations",
  messages: "Operations",
  tickets: "Operations",
  vehicles: "Fleet",
  maintenance: "Fleet",
  locations: "Fleet",
  customers: "People",
  idScan: "People",
  owners: "People",
  managers: "People",
  finances: "Finance",
  analytics: "Finance",
  promoCodes: "Growth",
  reviews: "Growth",
  marketing: "Growth",
  instagram: "Growth",
  googleCalendar: "Settings",
  agreements: "Settings",
};

export interface PanelNavItem {
  key: string;
  href: string;
  label: string;
  iconKey: PanelIconKey;
  sharedWithManager: boolean;
  /** Sidebar group; items without one render in the unlabeled top group. */
  section?: PanelNavSection;
}

const iconMap: Record<string, PanelIconKey> = {
  dashboard: "dashboard",
  calendar: "calendarDays",
  bookings: "calendar",
  vehicles: "car",
  blockedDates: "shieldBan",
  maintenance: "wrench",
  locations: "mapPin",
  finances: "dollarSign",
  tickets: "ticket",
  customers: "users",
  managers: "userCog",
  owners: "handshake",
  idScan: "scanLine",
  agreements: "fileSignature",
  promoCodes: "tag",
  reviews: "star",
  messages: "messageSquare",
  instagram: "instagram",
  analytics: "clipboard",
  marketing: "megaphone",
  googleCalendar: "calendarSync",
  invoices: "fileText",
};

export function getAdminNavItems(): PanelNavItem[] {
  return getAdminFeatures().map((feature) => ({
    key: feature.key,
    href: feature.adminPath,
    label: feature.label,
    iconKey: iconMap[feature.key] ?? "dashboard",
    sharedWithManager: feature.sharedWithManager,
    section: sectionMap[feature.key] ?? "Settings",
  }));
}

export function getManagerNavItems(): PanelNavItem[] {
  return getManagerFeatures().map((feature) => ({
    key: feature.key,
    href: feature.managerPath as string,
    label: feature.label,
    iconKey: iconMap[feature.key] ?? "dashboard",
    sharedWithManager: feature.sharedWithManager,
    section: sectionMap[feature.key] ?? "Settings",
  }));
}

/** Group nav items by section, preserving registry order inside each section. */
export function groupNavItems<T extends { section?: PanelNavSection }>(
  items: T[]
): { section: PanelNavSection; items: T[] }[] {
  return PANEL_NAV_SECTION_ORDER.map((section) => ({
    section,
    items: items.filter((item) => (item.section ?? "Overview") === section),
  })).filter((group) => group.items.length > 0);
}

/**
 * Title for the mobile header. Uses the longest matching nav prefix so nested
 * routes (e.g. /admin/customers/123) show "Customers" rather than "Dashboard"
 * — the home route only matches exactly.
 */
export function resolvePageTitle(
  pathname: string,
  navItems: Pick<PanelNavItem, "href" | "label">[],
  homeHref: string,
  fallback: string
): string {
  let best: { href: string; label: string } | null = null;
  for (const item of navItems) {
    const matches =
      item.href === homeHref
        ? pathname === homeHref
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (matches && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.label ?? fallback;
}

export function buildPageTitleMap(navItems: PanelNavItem[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of navItems) {
    map[item.href] = item.label;
  }
  return map;
}
