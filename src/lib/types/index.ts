import type { OutOfServiceInfo } from "@/lib/vehicles/service-status";

// Vehicle Types
export type VehicleCategory = "compact" | "sedan" | "suv" | "truck" | "luxury" | "van";

export interface VehicleSpecs {
  passengers: number;
  luggage: number;
  transmission: "Automatic" | "Manual";
  fuelType: "Gasoline" | "Diesel" | "Hybrid" | "Electric";
  mpg: number;
  doors: number;
}

export interface Vehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  category: VehicleCategory;
  images: string[];
  specs: VehicleSpecs;
  dailyRate: number;
  features: string[];
  isAvailable: boolean;
  description: string;
  color: string;
  mileage: number;
  licensePlate?: string;
  vin?: string;
  insuranceCardUrls?: string[];
  /** Admin only: number of registration documents on file. */
  registrationDocCount?: number;
  /** Admin only: latest registration expiry on file (YYYY-MM-DD). */
  registrationExpiresOn?: string | null;
  maintenanceStatus: "good" | "needs-service" | "in-maintenance";
  isPublished?: boolean;
  purchasePrice?: number;
  isFinanced?: boolean;
  monthlyPayment?: number;
  /** Monthly insurance premium; weekly owner settlement prorates this. */
  monthlyInsurance?: number;
  paymentDayOfMonth?: number;
  financingStartDate?: string;
  /** Set when sold: loan payments after this date are not counted. */
  financingEndDate?: string | null;
  /** Set when the vehicle is archived or sold ("Not in Service"). */
  outOfService?: OutOfServiceInfo | null;
  createdAt?: string;
}

/** Helper to get display name like "2024 Toyota Camry"
 * Handles missing fields gracefully to avoid undefined in output.
 */
export function getVehicleDisplayName(v: { year?: number | string; make?: string; model?: string } | null | undefined): string {
  if (!v) return "Unknown Vehicle";
  const year = v.year !== undefined && v.year !== null ? String(v.year).trim() : "";
  const make = v.make ? String(v.make).trim() : "";
  const model = v.model ? String(v.model).trim() : "";
  const parts = [year, make, model].filter(s => s !== "");
  return parts.length > 0 ? parts.join(" ") : "Unknown Vehicle";
}

// Booking Types
export type BookingStatus =
  | "pending_approval"
  | "pending"
  | "confirmed"
  | "active"
  | "completed"
  | "cancelled"
  | "no-show";

export type BookingStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface BookingExtra {
  id: string;
  name: string;
  pricePerDay: number;
  maxPrice: number | null;
  billingType: "per-day" | "per-day-capped" | "one-time";
  description: string;
  selected?: boolean;
}

export interface Booking {
  id: string;
  customerId: string;
  vehicleId: string;
  pickupDate: string;
  returnDate: string;
  extras: BookingExtra[];
  totalPrice: number;
  deposit: number;
  status: BookingStatus;
  agreement: RentalAgreement | null;
  createdAt: string;
  customerName?: string;
  vehicleName?: string;
}

// Customer Types
export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  dob: string;
  driverLicense: DriverLicense | null;
  /** True when a front-of-license photo is already on the profile or an earlier booking. */
  idDocumentOnFile?: boolean;
  /** True when a back-of-license photo is already on the profile or an earlier booking. */
  idBackOnFile?: boolean;
  /** The customer's own stored license photos (front / back), from the shared ID reader. */
  idDocumentUrl?: string | null;
  idDocumentBackUrl?: string | null;
  paymentMethods: PaymentMethod[];
  bookings: string[];
  createdAt: string;
  role: "customer" | "admin" | "manager" | "owner";
  /** Effective portal roles when user has manager + owner (or other dual assignment). */
  roles?: Array<"customer" | "admin" | "manager" | "owner">;
}

export interface DriverLicense {
  imageUrl: string;
  verified: boolean;
  verifiedAt: string | null;
  verifiedBy: string | null;
}

export interface PaymentMethod {
  id: string;
  type: "visa" | "mastercard" | "amex" | "discover";
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  isDefault: boolean;
}

// Rental Agreement
export interface RentalAgreement {
  id: string;
  bookingId: string;
  terms: string;
  signedName: string;
  signedAt: string;
  ipAddress: string;
}

// Review Types
export interface Review {
  id: string;
  customerId: string;
  customerName: string;
  vehicleId: string;
  rating: number;
  text: string;
  createdAt: string;
  isVerified: boolean;
}

// Blog Types
export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  author: string;
  category: string;
  publishedAt: string;
  featuredImage: string;
}

// Pricing Types
export interface PricingBreakdown {
  baseHours: number;
  baseDays: number;
  hourlyRate: number;
  baseRate: number;
  baseTotal: number;
  multiDayDiscount: number;
  insuranceDiscount: number;
  extras: { name: string; total: number }[];
  extrasTotal: number;
  setupFee: number;
  subtotal: number;
  tax: number;
  taxRate: number;
  total: number;
  deposit: number;
  dueAtPickup: number;
}

// Form Types
export interface ContactFormData {
  name: string;
  email: string;
  phone: string;
  message: string;
}

export interface BookingFormData {
  pickupDate: string;
  returnDate: string;
  vehicleCategory?: VehicleCategory;
  vehicleId?: string;
  extras: string[];
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerDob: string;
  driverLicenseImage?: File;
  signedName: string;
  agreedToTerms: boolean;
}

// API Response Types
export interface ApiResponse<T> {
  data: T;
  success: boolean;
  message?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  total: number;
  page: number;
  pageSize: number;
}

// Analytics Event Types
export interface AnalyticsEvent {
  name: string;
  properties?: Record<string, string | number | boolean>;
  timestamp: string;
}

// Toast/Notification Types
export type ToastType = "success" | "error" | "warning" | "info";

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

// Navigation
export interface NavItem {
  label: string;
  href: string;
  children?: NavItem[];
}

// Admin Dashboard Types
export interface DashboardMetrics {
  activeBookings: number;
  monthlyRevenue: number;
  fleetUtilization: number;
  pendingVerifications: number;
}

export interface ActivityItem {
  id: string;
  type: "booking" | "cancellation" | "signup" | "review";
  message: string;
  timestamp: string;
}

// Expense Types
export type ExpenseCategory = "maintenance" | "insurance" | "fuel" | "cleaning" | "parking" | "registration" | "other";

export interface Expense {
  id: string;
  vehicleId: string | null;
  category: ExpenseCategory;
  amount: number;
  description: string;
  date: string;
  createdAt: string;
}

// ─── Admin DB Row Types (snake_case — matches Supabase columns) ──────────

/** Pickup/dropoff location managed by admin */
export interface Location {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  lat?: number;
  lng?: number;
  surcharge: number;
  is_default: boolean;
  is_active: boolean;
  notes?: string;
  created_at: string;
}

/** Booking as returned by the API / Supabase (snake_case columns) */
export interface BookingDbRow {
  id: string;
  customer_id?: string;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  vehicleName: string;          // enriched by API join
  vehicle_id: string;
  pickup_date: string;
  return_date: string;
  pickup_time?: string;
  return_time?: string;
  total_price: number;
  deposit: number;
  status: string;
  created_at: string;
  id_document_url?: string;
  id_document_back_url?: string;
  /** Set by the admin bookings API: ID is on this booking, the profile, or another booking. */
  customer_id_on_file?: boolean;
  /** Set by the admin bookings API: the customer's stored ID front/back (falls back to this booking's). */
  customer_id_front_url?: string | null;
  customer_id_back_url?: string | null;
  insurance_proof_url?: string;
  insurance_opted_out?: boolean;
  signed_name?: string;
  agreement_signed_at?: string;
  rental_agreement_url?: string;
  extras?: BookingExtra[];
  admin_notes?: string;
  payment_method?: string;
  promo_code?: string;
  discount_amount?: number;
  is_overdue?: boolean;
  /** Recurring LT: unpaid contract balance through today (API-enriched). */
  is_payment_overdue?: boolean;
  /** Rolled weekly due date for recurring long-term rentals (API-enriched). */
  effective_return_date?: string;
  /** Cumulative contract total through today for recurring LT (weeks due × weekly rate). */
  effective_total_price?: number;
  recurring_weeks_due?: number;
  recurring_weekly_rate?: number;
  recurring_balance_due?: number;
  pickup_location_id?: string;
  pickup_location_name?: string;
  return_location_id?: string;
  return_location_name?: string;
  location_surcharge?: number;
  origin_channel?: "public_checkout" | "admin_panel" | "manager_panel" | "owner_panel" | "turo" | "unknown";
  created_by_role?: "admin" | "manager" | "customer" | null;
  created_by_user_id?: string | null;
  /** Per-booking permission: when true, managers may view this booking's financials. Admin-controlled. */
  manager_financial_access?: boolean | null;
}

/** Minimal vehicle info used in admin list views */
export interface VehicleListItem {
  id: string;
  year: number;
  make: string;
  model: string;
  dailyRate: number;
  isAvailable: boolean;
  outOfService?: OutOfServiceInfo | null;
}

/** Pre-generated time slot options (8 AM – 11:30 PM, 30-min intervals) */
export const TIME_SLOTS = (() => {
  const slots = [];
  for (let i = 0; i < 32; i++) {
    const hour = 8 + Math.floor(i / 2);
    if (hour >= 24) break;
    const minute = i % 2 === 0 ? 0 : 30;
    const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const h12 = hour === 12 ? 12 : hour > 12 ? hour - 12 : hour;
    const ampm = hour >= 12 ? "PM" : "AM";
    const label = `${h12}:${String(minute).padStart(2, "0")} ${ampm}`;
    slots.push({ value, label });
  }
  return slots;
})();

/** Payment method options for admin booking forms */
export const PAYMENT_METHODS = [
  { value: "stripe", label: "Stripe / Card" },
  { value: "cash", label: "Cash" },
  { value: "zelle", label: "Zelle" },
  { value: "venmo", label: "Venmo" },
  { value: "check", label: "Check" },
  { value: "other", label: "Other" },
] as const;

/** Booking status progression steps */
export const STATUS_STEPS = [
  "pending_approval",
  "pending",
  "confirmed",
  "active",
  "completed",
  "cancelled",
  "no-show",
] as const;

// ─── Owner Portal (Arbitrage Panel) Types ───────────────────────────

export type PayoutStatus = "pending" | "issued" | "paid";

/** Owner-facing booking status (derived from booking dates + status). */
export type OwnerBookingStatus = "upcoming" | "active" | "completed" | "cancelled";

/** Payout calculation breakdown shared by API + UI. */
export interface PayoutBreakdown {
  grossRevenue: number;
  processingFees: number;
  otherExpenses: number;
  netRevenue: number;
  platformFees: number;
  ownerPercentage: number;
  ownerPayout: number;
}

/** A booking as the owner sees it (their vehicle only, no other customer PII beyond name). */
export interface OwnerBooking extends PayoutBreakdown {
  id: string;
  /** Website booking vs Turo trip synced from email webhook. */
  kind?: "booking" | "turo";
  vehicleId: string;
  vehicleName: string;
  customerName: string;
  pickupDate: string;
  returnDate: string;
  rentalDays: number;
  status: OwnerBookingStatus;
  rawStatus: string;
  payoutStatus: PayoutStatus;
  payoutDate: string | null;
  createdAt: string;
  originChannel?: "public_checkout" | "admin_panel" | "manager_panel" | "owner_panel" | "unknown" | null;
}

/** Blocked date range visible to the owner (manual and owner-created blocks only; Turo trips are in OwnerBooking). */
export interface OwnerBlockedDate {
  id: string;
  vehicleId: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  source: string;
  /** True when the owner created the block and can remove it from the portal. */
  removable: boolean;
}

/** Aggregated owner dashboard metrics. */
export interface OwnerDashboardMetrics {
  totalRevenue: number;
  upcomingBookings: number;
  activeRentals: number;
  completedRentals: number;
  estimatedPayout: number;
  pendingPayouts: number;
  /** Financing payments already due, subtracted from vehicle revenue. */
  vehicleFinancing: number;
  lifetimeEarnings: number;
  utilizationRate: number;
  vehicleCount: number;
  monthlyRevenue: { month: string; revenue: number; payout: number }[];
}

/** Finance page summary derived from owner bookings. */
export interface OwnerFinanceSummary {
  currentMonthRevenue: number;
  currentMonthPayout: number;
  lifetimeRevenue: number;
  lifetimePayouts: number;
  pendingPayouts: number;
  /** This calendar month's financing payments, already removed from current-month revenue. */
  financingThisMonth: number;
  /** All financing payments already due, already removed from lifetime revenue. */
  financingLifetime: number;
}

/** A vehicle owned by an owner (subset for the portal). */
export interface OwnerVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  category: string;
  image: string | null;
  dailyRate: number;
  ownerPercentage: number;
  isAvailable: boolean;
  isFinanced?: boolean;
  monthlyPayment?: number;
  /** Monthly insurance premium; weekly owner settlement prorates this. */
  monthlyInsurance?: number;
  paymentDayOfMonth?: number;
  financingStartDate?: string | null;
  financingEndDate?: string | null;
  /** True when archived or sold; history stays visible but it can't be booked. */
  isOutOfService?: boolean;
  purchasePrice?: number;
}

export interface OwnerNotification {
  id: string;
  type:
    | "booking_created"
    | "booking_modified"
    | "booking_cancelled"
    | "payout_issued"
    | "availability_changed";
  title: string;
  message: string | null;
  bookingId: string | null;
  vehicleId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface OwnerBlockedDate {
  id: string;
  vehicleId: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  source: string;
}
