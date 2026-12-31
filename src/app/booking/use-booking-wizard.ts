"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useBooking } from "@/lib/context/booking-context";
import { useVehicles } from "@/lib/hooks/useVehicles";
import { useAuth } from "@/lib/context/auth-context";
import { useFleetBookedDates } from "@/lib/hooks/use-fleet-booked-dates";
import { getCheckoutTotal } from "@/lib/booking/checkout-total";
import { clampCreditApplication } from "@/lib/referrals/customer-credits";
import {
  canProceedForStep,
  getProceedHint,
  getStep1ValidationError,
  pickupDateFromQuery,
  searchDatesFromQuery,
  isVehicleBookedForSelection,
  type CanProceedInput,
  type CustomerDetailsState,
  type SearchDatesState,
  type WizardStep,
} from "@/lib/booking/wizard-validation";
import extras from "@/data/extras.json";
import { isSellableExtra } from "@/lib/extras-policy";
import { logger } from "@/lib/utils/logger";
import type { BookingExtra } from "@/lib/types";
import type { PublicVehicleJson } from "@/lib/vehicles/public-vehicle-fields";
import type { BookingLocation } from "@/app/booking/booking-constants";

export interface UseBookingWizardOptions {
  initialVehicles?: PublicVehicleJson[];
  initialLocations?: BookingLocation[];
}

function applyDefaultLocations(
  locations: BookingLocation[],
  setPickup: (id: string) => void,
  setReturn: (id: string) => void
) {
  const defaultLoc = locations.find((l) => l.is_default);
  if (defaultLoc) {
    setPickup(defaultLoc.id);
    setReturn(defaultLoc.id);
  }
}

export function useBookingWizard(options?: UseBookingWizardOptions) {
  const { initialVehicles, initialLocations } = options ?? {};
  const hasSsrLocations = Boolean(initialLocations && initialLocations.length > 0);
  const booking = useBooking();
  const { setCreditToApply } = booking;
  const searchParams = useSearchParams();
  const { user, isAuthenticated } = useAuth();

  const [vehicles, setVehicles] = useState<PublicVehicleJson[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);

  const [localExtras, setLocalExtras] = useState<BookingExtra[]>(() => {
    if (booking.extras && booking.extras.length > 0) {
      // A session saved before the coverage add-on was retired may still contain it.
      return booking.extras.filter(isSellableExtra);
    }
    return extras.filter(isSellableExtra).map((e) => ({
      ...e,
      selected: false,
      billingType: e.billingType as BookingExtra["billingType"],
    }));
  });

  const [insuranceProofFile, setInsuranceProofFile] = useState<File | null>(null);
  const [insuranceProofUrl, setInsuranceProofUrl] = useState<string | null>(null);
  const [uploadingInsuranceProof, setUploadingInsuranceProof] = useState(false);
  const [insuranceUploadError, setInsuranceUploadError] = useState("");
  // Renter has no insurance proof and has acknowledged the uninsured fee and full damage liability.
  const [uninsuredAck, setUninsuredAck] = useState(false);

  const {
    vehicles: hookVehicles,
    loading: hookLoading,
    error: hookError,
    retry: retryVehicles,
  } = useVehicles(true, { initialVehicles });
  const vehicleIds = useMemo(() => hookVehicles.map((v) => v.id), [hookVehicles]);
  const datesReady = Boolean(booking.pickupDate && booking.returnDate);
  const {
    bookedByVehicle: vehicleBookedDates,
    loading: checkingAvailability,
    error: availabilityError,
    retry: retryAvailability,
  } = useFleetBookedDates(vehicleIds, datesReady && hookVehicles.length > 0);

  useEffect(() => {
    setVehicles(hookVehicles);
    setVehiclesLoading(hookLoading);
    setVehiclesError(hookError);
  }, [hookVehicles, hookLoading, hookError]);

  const [preSelected, setPreSelected] = useState(false);
  const urlVehicleId = searchParams.get("vehicleId");
  const urlVehicleUnavailable =
    Boolean(urlVehicleId) &&
    !vehiclesLoading &&
    vehicles.length > 0 &&
    !vehicles.find((v) => v.id === urlVehicleId);

  useEffect(() => {
    if (preSelected || vehiclesLoading) return;
    const vehicleId = searchParams.get("vehicleId");
    if (vehicleId && !booking.selectedVehicle) {
      const vehicle = vehicles.find((v) => v.id === vehicleId);
      if (vehicle) {
        booking.selectVehicle(vehicle);
        setPreSelected(true);
      }
    }
  }, [searchParams, booking.selectedVehicle, preSelected, vehicles, vehiclesLoading, booking]);

  const [locations, setLocationsData] = useState<BookingLocation[]>(
    () => initialLocations ?? []
  );
  const [locationsLoading, setLocationsLoading] = useState(!hasSsrLocations);
  const [selectedPickupLocation, setSelectedPickupLocation] = useState("");
  const [selectedReturnLocation, setSelectedReturnLocation] = useState("");
  const [differentDropoff, setDifferentDropoff] = useState(false);

  useEffect(() => {
    if (hasSsrLocations && initialLocations) {
      setLocationsData(initialLocations);
      applyDefaultLocations(
        initialLocations,
        setSelectedPickupLocation,
        setSelectedReturnLocation
      );
      setLocationsLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchLocations() {
      try {
        const res = await fetch("/api/locations");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.success && !cancelled) {
          setLocationsData(data.data);
          applyDefaultLocations(
            data.data,
            setSelectedPickupLocation,
            setSelectedReturnLocation
          );
        } else if (!cancelled) {
          logger.error("Failed to fetch locations:", data.error);
        }
      } catch (err) {
        if (!cancelled) logger.error("Location fetch error:", err);
      }
      if (!cancelled) setLocationsLoading(false);
    }
    fetchLocations();
    return () => {
      cancelled = true;
    };
  }, [hasSsrLocations, initialLocations]);

  useEffect(() => {
    if (booking.pickupLocationId) setSelectedPickupLocation(booking.pickupLocationId);
    if (booking.returnLocationId) {
      setSelectedReturnLocation(booking.returnLocationId);
      if (booking.returnLocationId !== booking.pickupLocationId) {
        setDifferentDropoff(true);
      }
    }
  }, [booking.pickupLocationId, booking.returnLocationId]);

  const [details, setDetails] = useState<CustomerDetailsState>(() => {
    if (booking.customerDetails) return booking.customerDetails;
    return { name: "", email: "", phone: "", dob: "" };
  });

  useEffect(() => {
    if (isAuthenticated && user) {
      setDetails((prev) => ({
        name: prev.name || user.name || "",
        email: prev.email || user.email || "",
        phone: prev.phone || user.phone || "",
        dob: prev.dob || user.dob || "",
      }));
    }
  }, [isAuthenticated, user]);

  const [signedName, setSignedName] = useState("");
  const [agreementSignatures, setAgreementSignatures] = useState<Record<string, string | null>>({});
  const [agreementAckGps, setAgreementAckGps] = useState(false);
  const [agreementAckPayment, setAgreementAckPayment] = useState(false);

  const [linkDates] = useState(() => searchDatesFromQuery(searchParams.get("pickup"), searchParams.get("return")));
  const [searchDates, setSearchDates] = useState<SearchDatesState>(() => {
    if (linkDates) return linkDates;
    if (booking.pickupDate && booking.returnDate) {
      return {
        pickup: booking.pickupDate,
        return: booking.returnDate,
        pickupTime: booking.pickupTime || "10:00",
        returnTime: booking.returnTime || "10:00",
      };
    }
    return { pickup: pickupDateFromQuery(searchParams.get("pickup")) ?? "", return: "", pickupTime: "10:00", returnTime: "10:00" };
  });

  const [showPickupCalendar, setShowPickupCalendar] = useState(false);
  const [showReturnCalendar, setShowReturnCalendar] = useState(false);
  const [showPickupTimePicker, setShowPickupTimePicker] = useState(false);
  const [showReturnTimePicker, setShowReturnTimePicker] = useState(false);
  const [calendarViewDate, setCalendarViewDate] = useState(new Date());
  const [showDobCalendar, setShowDobCalendar] = useState(false);
  const [dobViewDate, setDobViewDate] = useState(
    new Date(new Date().getFullYear() - 25, new Date().getMonth(), 1)
  );
  const [promoInput, setPromoInput] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [creditBalance, setCreditBalance] = useState(0);
  const [creditLoading, setCreditLoading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [idDocumentUrl, setIdDocumentUrl] = useState<string | null>(booking.idDocumentUrl);
  const [idDocumentBackUrl, setIdDocumentBackUrl] = useState<string | null>(booking.idDocumentBackUrl);
  const [idRequiredError, setIdRequiredError] = useState("");
  const idOnFile = Boolean(isAuthenticated && user?.idDocumentOnFile);
  const idBackOnFile = Boolean(isAuthenticated && user?.idBackOnFile);
  const [uploadingId, setUploadingId] = useState(false);
  const [dateValidationError, setDateValidationError] = useState("");

  useEffect(() => {
    if (booking.idDocumentUrl) setIdDocumentUrl(booking.idDocumentUrl);
  }, [booking.idDocumentUrl]);

  useEffect(() => {
    if (booking.idDocumentBackUrl) setIdDocumentBackUrl(booking.idDocumentBackUrl);
  }, [booking.idDocumentBackUrl]);

  useEffect(() => {
    if (booking.selectedVehicle && booking.pickupDate && booking.returnDate) {
      booking.setExtras(localExtras);
      booking.recalculatePrice();
    }
  }, [
    localExtras,
    booking.selectedVehicle,
    booking.pickupDate,
    booking.returnDate,
    booking.pickupTime,
    booking.returnTime,
    booking.setExtras,
    booking.recalculatePrice,
  ]);

  const currentStepRef = useRef(booking.currentStep);
  useEffect(() => {
    currentStepRef.current = booking.currentStep;
  }, [booking.currentStep]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (currentStepRef.current > 1 && currentStepRef.current < 7) {
        e.preventDefault();
        e.returnValue = "";
        return "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  useEffect(() => {
    const anyOverlayOpen =
      showPickupCalendar ||
      showReturnCalendar ||
      showPickupTimePicker ||
      showReturnTimePicker ||
      showDobCalendar;
    if (anyOverlayOpen) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [
    showPickupCalendar,
    showReturnCalendar,
    showPickupTimePicker,
    showReturnTimePicker,
    showDobCalendar,
  ]);

  const isVehicleBooked = useCallback(
    (vehicleId: string) =>
      isVehicleBookedForSelection(
        vehicleId,
        vehicleBookedDates,
        booking.pickupDate,
        booking.returnDate,
        booking.pickupTime,
        booking.returnTime,
      ),
    [
      vehicleBookedDates,
      booking.pickupDate,
      booking.returnDate,
      booking.pickupTime,
      booking.returnTime,
    ],
  );

  const checkoutTotal = getCheckoutTotal(
    booking.pricing,
    booking.locationSurcharge,
    booking.creditToApply,
  );

  const subtotalBeforeCredit = getCheckoutTotal(booking.pricing, booking.locationSurcharge, 0);

  useEffect(() => {
    if (!isAuthenticated) {
      setCreditBalance(0);
      setCreditToApply(0);
      return;
    }

    let cancelled = false;
    setCreditLoading(true);

    fetch("/api/account/referral", { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const balance = Number(data?.data?.balance ?? 0);
        setCreditBalance(Number.isFinite(balance) ? balance : 0);
      })
      .catch((error) => {
        logger.error("Failed to load account credit:", error);
      })
      .finally(() => {
        if (!cancelled) setCreditLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, setCreditToApply]);

  const handleApplyCredit = useCallback(
    (amount: number) => {
      const applied = clampCreditApplication(amount, creditBalance, subtotalBeforeCredit);
      setCreditToApply(applied);
    },
    [setCreditToApply, creditBalance, subtotalBeforeCredit],
  );

  const handleApplyMaxCredit = useCallback(() => {
    handleApplyCredit(creditBalance);
  }, [creditBalance, handleApplyCredit]);

  const handleClearCredit = useCallback(() => {
    setCreditToApply(0);
  }, [setCreditToApply]);

  const getProceedInput = useCallback(
    (): CanProceedInput => ({
        step: booking.currentStep as WizardStep,
        searchDates,
        locationsCount: locations.length,
        selectedPickupLocation,
        selectedVehicle: booking.selectedVehicle,
        checkingAvailability,
        availabilityError,
        vehicleBookedDates,
        pickupDate: booking.pickupDate,
        returnDate: booking.returnDate,
        pickupTime: booking.pickupTime,
        returnTime: booking.returnTime,
        localExtras,
        insuranceProofUrl,
        uninsuredAck,
        details,
        idDocumentUrl,
        idOnFile,
        uploadingId,
        agreementSignatures,
        signedName,
        agreementAckGps,
        agreementAckPayment,
      }),
    [
      booking.currentStep,
      searchDates,
      locations.length,
      selectedPickupLocation,
      booking.selectedVehicle,
      checkingAvailability,
      availabilityError,
      vehicleBookedDates,
      booking.pickupDate,
      booking.returnDate,
      booking.pickupTime,
      booking.returnTime,
      localExtras,
      insuranceProofUrl,
      uninsuredAck,
      details,
      idDocumentUrl,
      idOnFile,
      uploadingId,
      agreementSignatures,
      signedName,
      agreementAckGps,
      agreementAckPayment,
    ],
  );

  const canProceed = useCallback(() => canProceedForStep(getProceedInput()), [getProceedInput]);
  /** Why Continue is disabled on steps 3-6, shown next to the button. */
  const proceedHint = useCallback(() => getProceedHint(getProceedInput()), [getProceedInput]);

  const handleToggleExtra = (id: string) => {
    setLocalExtras((prev) => prev.map((e) => (e.id === id ? { ...e, selected: !e.selected } : e)));
  };

  const handleApplyPromo = async () => {
    if (!promoInput.trim()) return;
    setPromoLoading(true);
    setPromoError("");
    const result = await booking.applyPromoCode(promoInput.trim().toUpperCase());
    if (!result.success) setPromoError(result.error || "Invalid promo code");
    setPromoLoading(false);
  };

  const handleRemovePromo = () => {
    booking.clearPromoCode();
    setPromoInput("");
    setPromoError("");
  };

  const handleNext = () => {
    if (!canProceed()) {
      if (booking.currentStep === 1) {
        setDateValidationError(
          getStep1ValidationError({
            searchDates,
            locationsCount: locations.length,
            selectedPickupLocation,
          }) ?? "",
        );
      }
      if (booking.currentStep === 5) {
        setIdRequiredError("Please upload a photo of your ID to continue");
      }
      return;
    }

    if (booking.currentStep === 1) {
      setDateValidationError("");
      booking.setDates(searchDates.pickup, searchDates.return, searchDates.pickupTime, searchDates.returnTime);
      const pickupLoc = locations.find((l) => l.id === selectedPickupLocation);
      const returnLoc = differentDropoff
        ? locations.find((l) => l.id === selectedReturnLocation)
        : pickupLoc;
      const totalSurcharge =
        (pickupLoc?.surcharge || 0) +
        // Checkout charges each distinct location once, so a "different" drop-off at the
        // same location must not add its surcharge twice here either.
        (differentDropoff && returnLoc && returnLoc.id !== pickupLoc?.id ? returnLoc.surcharge || 0 : 0);
      booking.setLocations(
        selectedPickupLocation || null,
        differentDropoff ? selectedReturnLocation : selectedPickupLocation || null,
        pickupLoc?.name || null,
        (differentDropoff ? returnLoc?.name : pickupLoc?.name) || null,
        totalSurcharge,
      );
    }
    if (booking.currentStep === 4) booking.setCustomerDetails(details);
    if (booking.currentStep === 3) {
      booking.setExtras(localExtras);
      booking.recalculatePrice();
      // "Opted out" now means: no proof of insurance (uninsured fee and full damage liability apply).
      booking.setInsuranceProof(insuranceProofUrl, !insuranceProofUrl);
    }
    if (booking.currentStep === 5) {
      booking.setIdDocumentUrl(idDocumentUrl);
      booking.setIdDocumentBackUrl(idDocumentBackUrl);
    }
    if (booking.currentStep === 6) {
      booking.setSignedName(signedName);
      booking.setAgreementSignatures(agreementSignatures);
      booking.setAgreementAcks(agreementAckGps, agreementAckPayment);
    }
    booking.nextStep();
  };

  // Dates chosen on the home page: go straight to the cars once the default pickup location is set.
  // If the dates can't be booked, handleNext shows why and the customer stays on the date step.
  const skipDateStep = useRef(Boolean(linkDates));
  useEffect(() => {
    if (!skipDateStep.current || locationsLoading || (locations.length > 0 && !selectedPickupLocation)) return;
    skipDateStep.current = false;
    if (booking.currentStep === 1) handleNext();
  });

  const handleStepClick = (step: WizardStep) => booking.setStep(step);

  return {
    booking,
    currentStep: booking.currentStep as WizardStep,
    checkoutTotal,
    canProceed,
    proceedHint,
    handleNext,
    handleStepClick,
    handleToggleExtra,
    handleApplyPromo,
    handleRemovePromo,
    vehicles,
    vehiclesLoading,
    vehiclesError,
    retryVehicles,
    checkingAvailability,
    availabilityError,
    retryAvailability,
    urlVehicleUnavailable,
    isVehicleBooked,
    localExtras,
    setLocalExtras,
    insuranceProofFile,
    setInsuranceProofFile,
    insuranceProofUrl,
    setInsuranceProofUrl,
    uploadingInsuranceProof,
    setUploadingInsuranceProof,
    insuranceUploadError,
    setInsuranceUploadError,
    uninsuredAck,
    setUninsuredAck,
    locations,
    locationsLoading,
    selectedPickupLocation,
    setSelectedPickupLocation,
    selectedReturnLocation,
    setSelectedReturnLocation,
    differentDropoff,
    setDifferentDropoff,
    details,
    setDetails,
    signedName,
    setSignedName,
    agreementSignatures,
    setAgreementSignatures,
    agreementAckGps,
    setAgreementAckGps,
    agreementAckPayment,
    setAgreementAckPayment,
    searchDates,
    setSearchDates,
    showPickupCalendar,
    setShowPickupCalendar,
    showReturnCalendar,
    setShowReturnCalendar,
    showPickupTimePicker,
    setShowPickupTimePicker,
    showReturnTimePicker,
    setShowReturnTimePicker,
    calendarViewDate,
    setCalendarViewDate,
    showDobCalendar,
    setShowDobCalendar,
    dobViewDate,
    setDobViewDate,
    promoInput,
    setPromoInput,
    promoLoading,
    promoError,
    setPromoError,
    creditBalance,
    creditLoading,
    creditApplied: booking.creditToApply,
    handleApplyCredit,
    handleApplyMaxCredit,
    handleClearCredit,
    subtotalBeforeCredit,
    isAuthenticated,
    uploadedFile,
    setUploadedFile,
    uploadError,
    setUploadError,
    idDocumentUrl,
    setIdDocumentUrl,
    idDocumentBackUrl,
    setIdDocumentBackUrl,
    idRequiredError,
    setIdRequiredError,
    idOnFile,
    idBackOnFile,
    uploadingId,
    setUploadingId,
    dateValidationError,
  };
}

export type BookingWizardState = ReturnType<typeof useBookingWizard>;
