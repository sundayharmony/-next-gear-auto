import { rangesConflictWithSelection, type BookedRange } from "@/lib/booking/booked-ranges";
import { localMidnightFromYyyyMmDd } from "@/lib/utils/booking-dates";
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

/** Returns true when the customer is at least 18 years old. */
export function isCustomerAtLeast18(dob: string): boolean {
  const parsed = new Date(dob);
  if (isNaN(parsed.getTime())) return false;
  const today = new Date();
  const birthdayThisYear = new Date(today.getFullYear(), parsed.getMonth(), parsed.getDate());
  const age =
    birthdayThisYear > today
      ? today.getFullYear() - parsed.getFullYear() - 1
      : today.getFullYear() - parsed.getFullYear();
  return age >= 18;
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
