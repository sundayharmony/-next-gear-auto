import { rangesConflictWithSelection, type BookedRange } from "@/lib/booking/booked-ranges";
import { isoDateOrderingOk, isYyyyMmDd, localMidnightFromYyyyMmDd } from "@/lib/utils/booking-dates";
import { calculateRentalHours } from "@/lib/utils/price-calculator";
import { isValidEmailFormat } from "@/lib/utils/validation";
import {
  PUBLIC_BOOKING_ADVANCE_ERROR,
  publicPickupMeetsMinimumAdvance,
} from "@/lib/booking/public-booking-guards";
import { hasPrimaryAgreementSignature } from "@/data/agreement-fields";
import type { BookingExtra, Vehicle } from "@/lib/types";

export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface SearchDatesState {
  pickup: string;
  return: string;
  pickupTime: string;
  returnTime: string;
}

/** Dates passed in the /booking link (home page search); null unless both are real days in order. */
export function searchDatesFromQuery(pickup: string | null, returnDate: string | null): SearchDatesState | null {
  if (!isYyyyMmDd(pickup) || !isYyyyMmDd(returnDate) || !isoDateOrderingOk(pickup, returnDate)) return null;
  return { pickup, return: returnDate, pickupTime: "10:00", returnTime: "10:00" };
}

/** A lone pickup day from the /booking link: prefilled, and the customer picks the return on the date step. */
export function pickupDateFromQuery(pickup: string | null): string | null {
  return isYyyyMmDd(pickup) ? pickup : null;
}

export interface CustomerDetailsState {
  name: string;
  email: string;
  phone: string;
  dob: string;
}

export interface Step1ValidationInput {
  searchDates: SearchDatesState;
  locationsCount: number;
  selectedPickupLocation: string;
  now?: Date;
}

/** Pure validation for step 1 — safe to call during render (e.g. disabled button). */
export function getStep1ValidationError(input: Step1ValidationInput): string | null {
  const { searchDates, locationsCount, selectedPickupLocation } = input;

  if (!searchDates.pickup || !searchDates.return || !searchDates.pickupTime || !searchDates.returnTime) {
    return null;
  }

  const today = new Date(input.now ?? new Date());
  today.setHours(0, 0, 0, 0);
  const pickupDate = localMidnightFromYyyyMmDd(searchDates.pickup);
  if (isNaN(pickupDate.getTime()) || pickupDate < today) {
    return "Pick-up date cannot be in the past";
  }

  if (
    !publicPickupMeetsMinimumAdvance(
      searchDates.pickup,
      searchDates.pickupTime,
      input.now,
    )
  ) {
    return PUBLIC_BOOKING_ADVANCE_ERROR;
  }

  const returnDate = localMidnightFromYyyyMmDd(searchDates.return);
  if (isNaN(returnDate.getTime())) {
    return "Please select valid pick-up and return dates";
  }

  if (returnDate < pickupDate) {
    return "Return date must be on or after pick-up date";
  }

  try {
    const rentalHours = calculateRentalHours(
      searchDates.pickup,
      searchDates.return,
      searchDates.pickupTime,
      searchDates.returnTime,
    );
    if (rentalHours > 90 * 24) {
      return "Maximum rental duration is 90 days";
    }
  } catch {
    return "Return time must be after pickup time";
  }

  if (locationsCount > 0 && !selectedPickupLocation) {
    return "Please select a pickup location";
  }

  return null;
}

/**
 * Returns true when the customer is at least 18 years old (on `today`, local
 * calendar). A YYYY-MM-DD dob is read as a calendar day: `new Date("2008-12-21")`
 * is UTC midnight, i.e. the evening of Dec 20 in the US, which let customers
 * through one day before their 18th birthday.
 */
export function isCustomerAtLeast18(dob: string, today: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob.trim());
  let year: number, month: number, day: number;
  if (m) {
    year = Number(m[1]);
    month = Number(m[2]) - 1;
    day = Number(m[3]);
  } else {
    const parsed = new Date(dob);
    if (isNaN(parsed.getTime())) return false;
    year = parsed.getFullYear();
    month = parsed.getMonth();
    day = parsed.getDate();
  }
  const turned18 = new Date(year + 18, month, day);
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return turned18 <= todayMidnight;
}

export interface CanProceedInput {
  step: WizardStep;
  searchDates: SearchDatesState;
  locationsCount: number;
  selectedPickupLocation: string;
  selectedVehicle: Vehicle | null;
  checkingAvailability: boolean;
  availabilityError: string | null;
  vehicleBookedDates: Record<string, BookedRange[]>;
  pickupDate: string;
  returnDate: string;
  pickupTime: string;
  returnTime: string;
  localExtras: BookingExtra[];
  insuranceProofUrl: string | null;
  uninsuredAck: boolean;
  details: CustomerDetailsState;
  idDocumentUrl: string | null;
  /** Signed-in customer already has a front-of-license photo on file. */
  idOnFile?: boolean;
  uploadingId: boolean;
  agreementSignatures: Record<string, string | null>;
  signedName: string;
  agreementAckGps: boolean;
  agreementAckPayment: boolean;
}

export function isVehicleBookedForSelection(
  vehicleId: string,
  vehicleBookedDates: Record<string, BookedRange[]>,
  pickupDate: string,
  returnDate: string,
  pickupTime: string,
  returnTime: string,
): boolean {
  return rangesConflictWithSelection(
    vehicleBookedDates[vehicleId],
    pickupDate,
    returnDate,
    pickupTime,
    returnTime,
  );
}

export function canProceedForStep(input: CanProceedInput): boolean {
  switch (input.step) {
    case 1:
      return (
        getStep1ValidationError({
          searchDates: input.searchDates,
          locationsCount: input.locationsCount,
          selectedPickupLocation: input.selectedPickupLocation,
        }) === null &&
        !!input.searchDates.pickup &&
        !!input.searchDates.return &&
        !!input.searchDates.pickupTime &&
        !!input.searchDates.returnTime
      );
    case 2:
      return (
        !!input.selectedVehicle &&
        !input.checkingAvailability &&
        !input.availabilityError &&
        !isVehicleBookedForSelection(
          input.selectedVehicle.id,
          input.vehicleBookedDates,
          input.pickupDate,
          input.returnDate,
          input.pickupTime,
          input.returnTime,
        )
      );
    case 3:
      // Renters bring their own insurance. They either upload proof, or acknowledge that without
      // proof the uninsured driver fee applies and they pay out of pocket for all damage.
      return Boolean(input.insuranceProofUrl) || input.uninsuredAck;
    case 4:
      if (!input.details.name || !input.details.email || !input.details.phone || !input.details.dob) {
        return false;
      }
      if (!isCustomerAtLeast18(input.details.dob)) return false;
      return isValidEmailFormat(input.details.email);
    case 5:
      return (!!input.idDocumentUrl || !!input.idOnFile) && !input.uploadingId;
    case 6:
      return (
        hasPrimaryAgreementSignature(input.agreementSignatures) &&
        !!input.signedName.trim() &&
        input.agreementAckGps &&
        input.agreementAckPayment
      );
    case 7:
      return true;
    default:
      return false;
  }
}

/**
 * Plain-language reason the Continue button is disabled on steps 3-6, or null when nothing is
 * missing (or the step shows its own errors). Mirrors canProceedForStep for those steps.
 */
export function getProceedHint(input: CanProceedInput): string | null {
  switch (input.step) {
    case 3:
      return input.insuranceProofUrl || input.uninsuredAck
        ? null
        : "Upload proof of insurance or tick the box that you don't have it.";
    case 4: {
      const d = input.details;
      const missing = [
        !d.name && "full name",
        !d.email && "email",
        !d.phone && "phone",
        !d.dob && "date of birth",
      ].filter((x): x is string => Boolean(x));
      if (missing.length) return `Add your ${joinList(missing)} to continue.`;
      if (!isValidEmailFormat(d.email)) return "Enter a valid email address.";
      if (!isCustomerAtLeast18(d.dob)) return "You must be at least 18 years old to rent.";
      return null;
    }
    case 5:
      if (input.uploadingId) return "Uploading your ID…";
      return input.idDocumentUrl || input.idOnFile ? null : "Upload a photo of your driver's license to continue.";
    case 6: {
      const missing = [
        !(input.agreementAckGps && input.agreementAckPayment) && "tick both agreement boxes",
        !input.signedName.trim() && "type your full legal name",
        !hasPrimaryAgreementSignature(input.agreementSignatures) && "apply your signature",
      ].filter((x): x is string => Boolean(x));
      if (!missing.length) return null;
      return `To continue, ${joinList(missing)}.`;
    }
    default:
      return null;
  }
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
