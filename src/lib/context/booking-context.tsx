"use client";

import React, { createContext, useContext, useReducer, useCallback, useEffect, useMemo, useRef } from "react";
import { getCheckoutTotal } from "@/lib/booking/checkout-total";
import { logBookingEvent } from "@/lib/booking/booking-events";
import type { Vehicle, BookingExtra, BookingStep, PricingBreakdown } from "@/lib/types";
import { calculatePricing, calculateRentalHours, applyDiscount, type PromoDiscount } from "@/lib/utils/price-calculator";
import { logger } from "@/lib/utils/logger";
import { csrfFetch } from "@/lib/utils/csrf-fetch";
import { isSameSiteHost } from "@/lib/utils/safe-url";

interface BookingState {
  currentStep: BookingStep;
  pickupDate: string;
  returnDate: string;
  pickupTime: string;
  returnTime: string;
  selectedVehicle: Vehicle | null;
  extras: BookingExtra[];
  pricing: PricingBreakdown | null;
  customerDetails: {
    name: string;
    email: string;
    phone: string;
    dob: string;
  };
  signedName: string;
  agreementSignatures: Record<string, string | null>;
  agreementAckGps: boolean;
  agreementAckPayment: boolean;
  promoCode: string | null;
  promoDiscount: PromoDiscount | null;
  isSubmitting: boolean;
  bookingId: string | null;
  error: string | null;
  insuranceProofUrl: string | null;
  insuranceOptedOut: boolean;
  idDocumentUrl: string | null;
  idDocumentBackUrl: string | null;
  pickupLocationId: string | null;
  returnLocationId: string | null;
  pickupLocationName: string | null;
  returnLocationName: string | null;
  locationSurcharge: number;
  creditToApply: number;
}

type BookingAction =
  | { type: "SET_DATES"; payload: { pickupDate: string; returnDate: string; pickupTime?: string; returnTime?: string } }
  | { type: "SELECT_VEHICLE"; payload: Vehicle }
  | { type: "SET_EXTRAS"; payload: BookingExtra[] }
  | { type: "TOGGLE_EXTRA"; payload: string }
  | { type: "SET_CUSTOMER_DETAILS"; payload: BookingState["customerDetails"] }
  | { type: "SET_SIGNED_NAME"; payload: string }
  | { type: "SET_AGREEMENT_SIGNATURES"; payload: Record<string, string | null> }
  | { type: "SET_AGREEMENT_ACKS"; payload: { gps: boolean; payment: boolean } }
  | { type: "SET_STEP"; payload: BookingStep }
  | { type: "NEXT_STEP" }
  | { type: "PREV_STEP" }
  | { type: "CALCULATE_PRICING" }
  | { type: "SUBMIT_START" }
  | { type: "SUBMIT_SUCCESS"; payload: string }
  | { type: "SUBMIT_ERROR"; payload: string }
  | { type: "SET_PROMO"; payload: { code: string; discount: PromoDiscount } }
  | { type: "CLEAR_PROMO" }
  | { type: "SET_INSURANCE_PROOF"; payload: { url: string | null; optedOut: boolean } }
  | { type: "SET_ID_DOCUMENT_URL"; payload: string | null }
  | { type: "SET_ID_DOCUMENT_BACK_URL"; payload: string | null }
  | { type: "SET_LOCATIONS"; payload: { pickupLocationId: string | null; returnLocationId: string | null; pickupLocationName: string | null; returnLocationName: string | null; surcharge: number } }
  | { type: "SET_CREDIT_TO_APPLY"; payload: number }
  | { type: "RESET" };

const initialState: BookingState = {
  currentStep: 1,
  pickupDate: "",
  returnDate: "",
  pickupTime: "10:00",
  returnTime: "10:00",
  selectedVehicle: null,
  extras: [],
  pricing: null,
  customerDetails: { name: "", email: "", phone: "", dob: "" },
  signedName: "",
  agreementSignatures: {},
  agreementAckGps: false,
  agreementAckPayment: false,
  promoCode: null,
  promoDiscount: null,
  isSubmitting: false,
  bookingId: null,
  error: null,
  insuranceProofUrl: null,
  insuranceOptedOut: false,
  idDocumentUrl: null,
  idDocumentBackUrl: null,
  pickupLocationId: null,
  returnLocationId: null,
  pickupLocationName: null,
  returnLocationName: null,
  locationSurcharge: 0,
  creditToApply: 0,
};

function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case "SET_DATES":
      return {
        ...state,
        pickupDate: action.payload.pickupDate,
        returnDate: action.payload.returnDate,
        pickupTime: action.payload.pickupTime ?? state.pickupTime,
        returnTime: action.payload.returnTime ?? state.returnTime,
      };
    case "SELECT_VEHICLE":
      return { ...state, selectedVehicle: action.payload };
    case "SET_EXTRAS":
      return { ...state, extras: action.payload };
    case "TOGGLE_EXTRA":
      return {
        ...state,
        extras: state.extras.map((e) =>
          e.id === action.payload ? { ...e, selected: !e.selected } : e
        ),
      };
    case "SET_CUSTOMER_DETAILS":
      return { ...state, customerDetails: action.payload };
    case "SET_SIGNED_NAME":
      return { ...state, signedName: action.payload };
    case "SET_AGREEMENT_SIGNATURES":
      return { ...state, agreementSignatures: action.payload };
    case "SET_AGREEMENT_ACKS":
      return {
        ...state,
        agreementAckGps: action.payload.gps,
        agreementAckPayment: action.payload.payment,
      };
    case "SET_STEP":
      return { ...state, currentStep: action.payload };
    case "NEXT_STEP":
      return { ...state, currentStep: Math.min(state.currentStep + 1, 7) as BookingStep };
    case "PREV_STEP":
      return { ...state, currentStep: Math.max(state.currentStep - 1, 1) as BookingStep };
    case "CALCULATE_PRICING": {
      if (!state.selectedVehicle || !state.pickupDate || !state.returnDate) return state;
      let hours = 0;
      try {
        hours = calculateRentalHours(state.pickupDate, state.returnDate, state.pickupTime, state.returnTime);
      } catch (error) {
        logger.error("Error calculating rental hours:", error);
        hours = 0;
      }
      let pricing: PricingBreakdown & { discount?: PromoDiscount } = calculatePricing(
        hours,
        state.selectedVehicle.dailyRate,
        state.extras
      );
      // Apply promo discount if set
      if (state.promoDiscount) {
        pricing = applyDiscount(pricing, state.promoDiscount);
      }
      return { ...state, pricing };
    }
    case "SET_PROMO":
      return { ...state, promoCode: action.payload.code, promoDiscount: action.payload.discount };
    case "CLEAR_PROMO":
      return { ...state, promoCode: null, promoDiscount: null };
    case "SET_INSURANCE_PROOF":
      return { ...state, insuranceProofUrl: action.payload.url, insuranceOptedOut: action.payload.optedOut };
    case "SET_ID_DOCUMENT_URL":
      return { ...state, idDocumentUrl: action.payload };
    case "SET_ID_DOCUMENT_BACK_URL":
      return { ...state, idDocumentBackUrl: action.payload };
    case "SET_LOCATIONS":
      return {
        ...state,
        pickupLocationId: action.payload.pickupLocationId,
        returnLocationId: action.payload.returnLocationId,
        pickupLocationName: action.payload.pickupLocationName,
        returnLocationName: action.payload.returnLocationName,
        locationSurcharge: action.payload.surcharge,
      };
    case "SET_CREDIT_TO_APPLY":
      return { ...state, creditToApply: Math.max(0, action.payload) };
    case "SUBMIT_START":
      return { ...state, isSubmitting: true, error: null };
    case "SUBMIT_SUCCESS":
      return { ...state, isSubmitting: false, bookingId: action.payload };
    case "SUBMIT_ERROR":
      return { ...state, isSubmitting: false, error: action.payload };
    case "RESET":
      return { ...initialState };
    default:
      return state;
  }
}

interface BookingContextType extends BookingState {
  setDates: (pickupDate: string, returnDate: string, pickupTime?: string, returnTime?: string) => void;
  selectVehicle: (vehicle: Vehicle) => void;
  setExtras: (extras: BookingExtra[]) => void;
  toggleExtra: (extraId: string) => void;
  setCustomerDetails: (details: BookingState["customerDetails"]) => void;
  setSignedName: (name: string) => void;
  setAgreementSignatures: (signatures: Record<string, string | null>) => void;
  setAgreementAcks: (gps: boolean, payment: boolean) => void;
  setStep: (step: BookingStep) => void;
  nextStep: () => void;
  prevStep: () => void;
  recalculatePrice: () => void;
  applyPromoCode: (code: string) => Promise<{ success: boolean; error?: string }>;
  clearPromoCode: () => void;
  setInsuranceProof: (url: string | null, optedOut: boolean) => void;
  setIdDocumentUrl: (url: string | null) => void;
  setIdDocumentBackUrl: (url: string | null) => void;
  setLocations: (pickupLocationId: string | null, returnLocationId: string | null, pickupLocationName: string | null, returnLocationName: string | null, surcharge: number) => void;
  setCreditToApply: (amount: number) => void;
  submitBooking: () => Promise<void>;
  resetBooking: () => void;
}

const BookingContext = createContext<BookingContextType | undefined>(undefined);

function mapCheckoutError(status: number, message?: string): string {
  if (status === 409) {
    return (
      message ||
      "These dates were just booked by another customer. Please go back and select different dates."
    );
  }
  if (status === 400 && message?.toLowerCase().includes("price")) {
    return "Your quote has changed. Please review the updated total and try again.";
  }
  if (status === 502 || status === 503) {
    return message || "Payment could not be started. Please try again or contact support.";
  }
  if (status >= 500) {
    return "Our booking service is temporarily unavailable. Please try again in a moment.";
  }
  return message || "Checkout failed. Please try again.";
}

export function BookingProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(bookingReducer, initialState);
  const submitInFlightRef = useRef(false);

  const setDates = useCallback((pickupDate: string, returnDate: string, pickupTime?: string, returnTime?: string) => {
    dispatch({ type: "SET_DATES", payload: { pickupDate, returnDate, pickupTime, returnTime } });
  }, []);

  const selectVehicle = useCallback((vehicle: Vehicle) => {
    dispatch({ type: "SELECT_VEHICLE", payload: vehicle });
  }, []);

  const setExtras = useCallback((extras: BookingExtra[]) => {
    dispatch({ type: "SET_EXTRAS", payload: extras });
  }, []);

  const toggleExtra = useCallback((extraId: string) => {
    dispatch({ type: "TOGGLE_EXTRA", payload: extraId });
  }, []);

  const setCustomerDetails = useCallback((details: BookingState["customerDetails"]) => {
    dispatch({ type: "SET_CUSTOMER_DETAILS", payload: details });
  }, []);

  const setSignedName = useCallback((name: string) => {
    dispatch({ type: "SET_SIGNED_NAME", payload: name });
  }, []);

  const setAgreementSignatures = useCallback((signatures: Record<string, string | null>) => {
    dispatch({ type: "SET_AGREEMENT_SIGNATURES", payload: signatures });
  }, []);

  const setAgreementAcks = useCallback((gps: boolean, payment: boolean) => {
    dispatch({ type: "SET_AGREEMENT_ACKS", payload: { gps, payment } });
  }, []);

  const setStep = useCallback((step: BookingStep) => {
    dispatch({ type: "SET_STEP", payload: step });
  }, []);

  const nextStep = useCallback(() => dispatch({ type: "NEXT_STEP" }), []);
  const prevStep = useCallback(() => dispatch({ type: "PREV_STEP" }), []);
  const recalculatePrice = useCallback(() => dispatch({ type: "CALCULATE_PRICING" }), []);

  const applyPromoCode = useCallback(async (code: string): Promise<{ success: boolean; error?: string }> => {
    try {
      // Read subtotal from latest state via functional pattern isn't possible with
      // useReducer dispatch, so we accept the dep-array value as the best proxy.
      const res = await csrfFetch("/api/promo-codes/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, bookingAmount: state.pricing?.subtotal ?? 0 }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          error: data?.message || "Failed to validate promo code",
        };
      }
      if (data.success) {
        dispatch({ type: "SET_PROMO", payload: { code: data.data.code, discount: data.data } });
        // Recalculate pricing synchronously after promo is set
        dispatch({ type: "CALCULATE_PRICING" });
        return { success: true };
      }
      return { success: false, error: data.message || "Invalid promo code" };
    } catch {
      return { success: false, error: "Failed to validate promo code" };
    }
  }, [state.pricing?.subtotal, state.selectedVehicle, state.pickupDate, state.returnDate, state.extras]);

  const clearPromoCode = useCallback(() => {
    dispatch({ type: "CLEAR_PROMO" });
    dispatch({ type: "CALCULATE_PRICING" });
  }, []);

  const setInsuranceProof = useCallback((url: string | null, optedOut: boolean) => {
    dispatch({ type: "SET_INSURANCE_PROOF", payload: { url, optedOut } });
  }, []);

  const setIdDocumentBackUrl = useCallback((url: string | null) => {
    dispatch({ type: "SET_ID_DOCUMENT_BACK_URL", payload: url });
  }, []);

  const setIdDocumentUrl = useCallback((url: string | null) => {
    dispatch({ type: "SET_ID_DOCUMENT_URL", payload: url });
  }, []);

  const setLocations = useCallback((pickupLocationId: string | null, returnLocationId: string | null, pickupLocationName: string | null, returnLocationName: string | null, surcharge: number) => {
    dispatch({ type: "SET_LOCATIONS", payload: { pickupLocationId, returnLocationId, pickupLocationName, returnLocationName, surcharge } });
  }, []);

  const setCreditToApply = useCallback((amount: number) => {
    dispatch({ type: "SET_CREDIT_TO_APPLY", payload: amount });
  }, []);

  const submitBooking = useCallback(async () => {
    if (submitInFlightRef.current || state.isSubmitting) {
      return;
    }

    // Validate required data before submission
    if (!state.selectedVehicle?.id) {
      dispatch({ type: "SUBMIT_ERROR", payload: "Please select a vehicle." });
      return;
    }
    if (!state.pickupDate || !state.returnDate) {
      dispatch({ type: "SUBMIT_ERROR", payload: "Please select pickup and return dates." });
      return;
    }
    if (!state.customerDetails.name || !state.customerDetails.email || !state.customerDetails.phone || !state.customerDetails.dob) {
      dispatch({ type: "SUBMIT_ERROR", payload: "Please complete all customer details." });
      return;
    }
    if (!state.signedName) {
      dispatch({ type: "SUBMIT_ERROR", payload: "Please sign the rental agreement." });
      return;
    }
    if (!state.pricing) {
      dispatch({ type: "SUBMIT_ERROR", payload: "Unable to calculate pricing. Please try again." });
      return;
    }

    submitInFlightRef.current = true;
    dispatch({ type: "SUBMIT_START" });
    logBookingEvent("checkout_start", {
      vehicleId: state.selectedVehicle.id,
      step: state.currentStep,
    });

    const chargeTotal = getCheckoutTotal(state.pricing, state.locationSurcharge, state.creditToApply);

    try {
      // Call our checkout API which creates booking in Supabase + Stripe Checkout session
      const res = await csrfFetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId: state.selectedVehicle.id,
          vehicleName: `${state.selectedVehicle.year} ${state.selectedVehicle.make} ${state.selectedVehicle.model}`,
          pickupDate: state.pickupDate,
          returnDate: state.returnDate,
          pickupTime: state.pickupTime,
          returnTime: state.returnTime,
          extras: state.extras.filter((e) => e.selected),
          customerDetails: state.customerDetails,
          totalPrice: chargeTotal,
          deposit: state.pricing.deposit,
          signedName: state.signedName,
          promoCode: state.promoCode || undefined,
          discountAmount: state.promoDiscount?.discountAmount ?? 0,
          insuranceProofUrl: state.insuranceProofUrl,
          insuranceOptedOut: state.insuranceOptedOut,
          idDocumentUrl: state.idDocumentUrl,
          idDocumentBackUrl: state.idDocumentBackUrl,
          pickupLocationId: state.pickupLocationId,
          returnLocationId: state.returnLocationId,
          pickupLocationName: state.pickupLocationName,
          returnLocationName: state.returnLocationName,
          locationSurcharge: state.locationSurcharge,
          creditToApply: state.creditToApply > 0 ? state.creditToApply : undefined,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        const msg = mapCheckoutError(res.status, errorData?.message);
        if (res.status === 409) {
          logBookingEvent("checkout_overlap", { vehicleId: state.selectedVehicle.id });
        } else if (res.status === 400 && errorData?.message?.toLowerCase().includes("price")) {
          logBookingEvent("checkout_price_mismatch", { vehicleId: state.selectedVehicle.id });
        } else {
          logBookingEvent("checkout_failed", {
            status: res.status,
            vehicleId: state.selectedVehicle.id,
          });
        }
        dispatch({ type: "SUBMIT_ERROR", payload: msg });
        return;
      }
      const data = await res.json();

      if (data.success && data.data?.sessionUrl) {
        const sessionUrl = String(data.data.sessionUrl);
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(sessionUrl);
        } catch {
          dispatch({
            type: "SUBMIT_ERROR",
            payload: "Invalid checkout URL. Please try again.",
          });
          return;
        }

        // Accept Stripe-hosted checkout URLs and same-origin success URLs
        // (used for zero-dollar bookings that skip Stripe).
        const isStripeCheckout =
          parsedUrl.protocol === "https:" &&
          (parsedUrl.hostname === "checkout.stripe.com" ||
            parsedUrl.hostname === "pay.stripe.com");
        // Our own "request submitted" page. The server builds it from NEXT_PUBLIC_SITE_URL, which
        // may be the apex domain while the customer is on www (or the reverse): the booking already
        // exists by now, so an "Invalid checkout URL" here would invite a duplicate retry.
        const isOwnBookingPage =
          typeof window !== "undefined" &&
          isSameSiteHost(parsedUrl.hostname, window.location.hostname) &&
          parsedUrl.pathname.startsWith("/booking/");

        if (!isStripeCheckout && !isOwnBookingPage) {
          dispatch({
            type: "SUBMIT_ERROR",
            payload: "Invalid checkout URL. Please try again.",
          });
          return;
        }
        // Save agreement signatures to localStorage before redirecting to Stripe
        // (React state is lost during redirect, so we persist signatures here)
        if (state.agreementSignatures && Object.keys(state.agreementSignatures).length > 0) {
          try {
            localStorage.setItem(
              `nga_agreement_sigs_${data.data.bookingId}`,
              JSON.stringify({
                signatures: state.agreementSignatures,
                signedName: state.signedName,
                ackGpsTracking: state.agreementAckGps,
                ackPaymentAuthorization: state.agreementAckPayment,
              }),
            );
          } catch (error: unknown) {
            logger.warn("Failed to save agreement signatures to localStorage:", error);
          }
        }
        // Redirect to Stripe Checkout hosted page
        logBookingEvent("checkout_success", { bookingId: data.data.bookingId });
        dispatch({ type: "SUBMIT_SUCCESS", payload: data.data.bookingId });
        window.location.href = isStripeCheckout ? sessionUrl : parsedUrl.pathname + parsedUrl.search;
      } else {
        logBookingEvent("checkout_failed", { reason: "no_session_url" });
        dispatch({
          type: "SUBMIT_ERROR",
          payload: data.message || "Checkout failed. Please try again.",
        });
      }
    } catch {
      logBookingEvent("checkout_failed", { reason: "network" });
      dispatch({
        type: "SUBMIT_ERROR",
        payload: "Connection lost. Please check your network and try again.",
      });
    } finally {
      submitInFlightRef.current = false;
    }
  }, [state]);

  const resetBooking = useCallback(() => dispatch({ type: "RESET" }), []);

  // Cleanup on unmount: clear any stored booking state to prevent memory leaks
  useEffect(() => {
    return () => {
      // Reset booking state when provider unmounts
      dispatch({ type: "RESET" });
    };
  }, []);

  // Memoize context value to prevent unnecessary re-renders of consumers
  const contextValue = useMemo(
    () => ({
      ...state,
      setDates,
      selectVehicle,
      setExtras,
      toggleExtra,
      setCustomerDetails,
      setSignedName,
      setAgreementSignatures,
      setAgreementAcks,
      setStep,
      nextStep,
      prevStep,
      recalculatePrice,
      applyPromoCode,
      clearPromoCode,
      setInsuranceProof,
      setIdDocumentUrl,
      setIdDocumentBackUrl,
      setLocations,
      setCreditToApply,
      submitBooking,
      resetBooking,
    }),
    [
      state,
      setDates,
      selectVehicle,
      setExtras,
      toggleExtra,
      setCustomerDetails,
      setSignedName,
      setAgreementSignatures,
      setAgreementAcks,
      setStep,
      nextStep,
      prevStep,
      recalculatePrice,
      applyPromoCode,
      clearPromoCode,
      setInsuranceProof,
      setIdDocumentUrl,
      setIdDocumentBackUrl,
      setLocations,
      setCreditToApply,
      submitBooking,
      resetBooking,
    ]
  );

  return (
    <BookingContext.Provider value={contextValue}>
      {children}
    </BookingContext.Provider>
  );
}

export function useBooking() {
  const context = useContext(BookingContext);
  if (!context) throw new Error("useBooking must be used within a BookingProvider");
  return context;
}
