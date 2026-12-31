import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rangesConflictWithSelection } from "../src/lib/booking/booked-ranges";
import {
  canProceedForStep,
  getProceedHint,
  getStep1ValidationError,
  isCustomerAtLeast18,
  isVehicleBookedForSelection,
  pickupDateFromQuery,
  searchDatesFromQuery,
  type CanProceedInput,
  type SearchDatesState,
} from "../src/lib/booking/wizard-validation";
import { PRIMARY_AGREEMENT_SIGNATURE_ID } from "../src/data/agreement-fields";
import type { BookingExtra, Vehicle } from "../src/lib/types";

const baseSearchDates: SearchDatesState = {
  pickup: "2099-07-01",
  return: "2099-07-03",
  pickupTime: "10:00",
  returnTime: "10:00",
};

const mockVehicle: Vehicle = {
  id: "v1",
  year: 2024,
  make: "Toyota",
  model: "Camry",
  category: "sedan" as const,
  images: [],
  specs: { passengers: 5, luggage: 2, mpg: 30, transmission: "Automatic", fuelType: "Gasoline", doors: 4 },
  dailyRate: 80,
  features: [],
  isAvailable: true,
  description: "",
  color: "white",
  mileage: 10000,
  licensePlate: "ABC123",
  vin: "VIN123",
  maintenanceStatus: "good",
};

const mockExtras: BookingExtra[] = [
  {
    id: "e1",
    name: "Insurance",
    description: "Coverage",
    pricePerDay: 11.25,
    maxPrice: null,
    selected: true,
    billingType: "per-day",
  },
];

function baseCanProceed(overrides: Partial<CanProceedInput> = {}): CanProceedInput {
  return {
    step: 1,
    searchDates: baseSearchDates,
    locationsCount: 0,
    selectedPickupLocation: "",
    selectedVehicle: mockVehicle,
    checkingAvailability: false,
    availabilityError: null,
    vehicleBookedDates: {},
    pickupDate: baseSearchDates.pickup,
    returnDate: baseSearchDates.return,
    pickupTime: baseSearchDates.pickupTime,
    returnTime: baseSearchDates.returnTime,
    localExtras: mockExtras,
    insuranceProofUrl: null,
    uninsuredAck: false,
    details: { name: "Jane Doe", email: "jane@example.com", phone: "5551234567", dob: "1990-01-15" },
    idDocumentUrl: "https://example.com/id.jpg",
    uploadingId: false,
    agreementSignatures: { [PRIMARY_AGREEMENT_SIGNATURE_ID]: "data:image/png;base64,abc" },
    signedName: "Jane Doe",
    agreementAckGps: true,
    agreementAckPayment: true,
    ...overrides,
  };
}

describe("getStep1ValidationError", () => {
  it("returns null when dates incomplete", () => {
    assert.equal(
      getStep1ValidationError({
        searchDates: { pickup: "", return: "", pickupTime: "10:00", returnTime: "10:00" },
        locationsCount: 0,
        selectedPickupLocation: "",
      }),
      null
    );
  });

  it("rejects return before pickup", () => {
    assert.equal(
      getStep1ValidationError({
        searchDates: { pickup: "2099-07-05", return: "2099-07-03", pickupTime: "10:00", returnTime: "10:00" },
        locationsCount: 0,
        selectedPickupLocation: "",
      }),
      "Return date must be on or after pick-up date"
    );
  });

  it("requires pickup location when locations exist", () => {
    assert.equal(
      getStep1ValidationError({
        searchDates: baseSearchDates,
        locationsCount: 2,
        selectedPickupLocation: "",
      }),
      "Please select a pickup location"
    );
  });

  it("requires public pickup to be at least 24 hours away", () => {
    const now = new Date("2030-07-17T13:00:00.000Z"); // 9:00 AM America/New_York
    const base = {
      return: "2030-07-20",
      returnTime: "10:00",
      locationsCount: 0,
      selectedPickupLocation: "",
      now,
    };

    assert.equal(
      getStep1ValidationError({
        ...base,
        searchDates: {
          pickup: "2030-07-18",
          return: base.return,
          pickupTime: "08:59",
          returnTime: base.returnTime,
        },
      }),
      "Public bookings must be made at least 24 hours before pickup.",
    );
    assert.equal(
      getStep1ValidationError({
        ...base,
        searchDates: {
          pickup: "2030-07-18",
          return: base.return,
          pickupTime: "09:00",
          returnTime: base.returnTime,
        },
      }),
      null,
    );
  });
});

describe("isCustomerAtLeast18", () => {
  it("accepts adult DOB", () => {
    assert.equal(isCustomerAtLeast18("1990-06-01"), true);
  });

  it("rejects under-18 DOB", () => {
    const recent = new Date();
    recent.setFullYear(recent.getFullYear() - 10);
    const iso = recent.toISOString().slice(0, 10);
    assert.equal(isCustomerAtLeast18(iso), false);
  });

  it("treats the dob as a calendar day (18th birthday is the first allowed day)", () => {
    const today = new Date(2026, 11, 20, 21, 0); // Dec 20 2026, 9 PM local
    assert.equal(isCustomerAtLeast18("2008-12-21", today), false);
    assert.equal(isCustomerAtLeast18("2008-12-20", today), true);
    assert.equal(isCustomerAtLeast18("2008-01-01", new Date(2026, 0, 1, 0, 30)), true);
    assert.equal(isCustomerAtLeast18("2008-01-02", new Date(2026, 0, 1, 23, 30)), false);
    assert.equal(isCustomerAtLeast18("not a date", today), false);
  });
});

describe("canProceedForStep", () => {
  it("step 1 requires complete valid dates", () => {
    assert.equal(canProceedForStep(baseCanProceed({ step: 1 })), true);
    assert.equal(
      canProceedForStep(
        baseCanProceed({
          step: 1,
          searchDates: { ...baseSearchDates, return: "2099-06-01" },
        })
      ),
      false
    );
  });

  it("step 2 blocks booked vehicle", () => {
    const booked = {
      v1: [
        {
          pickupDate: "2099-07-01",
          returnDate: "2099-07-03",
          pickupTime: "10:00",
          returnTime: "10:00",
        },
      ],
    };
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 2, vehicleBookedDates: booked })),
      false
    );
  });

  it("step 3 requires proof of insurance or the uninsured acknowledgment", () => {
    assert.equal(canProceedForStep(baseCanProceed({ step: 3 })), false);
    assert.equal(canProceedForStep(baseCanProceed({ step: 3, uninsuredAck: true })), true);
    assert.equal(
      canProceedForStep(
        baseCanProceed({ step: 3, insuranceProofUrl: "https://example.com/proof.pdf" })
      ),
      true
    );
  });

  it("step 4 validates email and age", () => {
    assert.equal(canProceedForStep(baseCanProceed({ step: 4 })), true);
    assert.equal(
      canProceedForStep(
        baseCanProceed({
          step: 4,
          details: { ...baseCanProceed().details, email: "not-an-email" },
        })
      ),
      false
    );
  });

  it("step 5 passes without an upload when the front of the license is already on file", () => {
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 5, idDocumentUrl: null, idOnFile: true })),
      true,
    );
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 5, idDocumentUrl: null, idOnFile: true, uploadingId: true })),
      false,
    );
  });

  it("step 5 requires uploaded ID", () => {
    assert.equal(canProceedForStep(baseCanProceed({ step: 5 })), true);
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 5, idDocumentUrl: null })),
      false
    );
  });

  it("step 6 requires primary signature, legal name, and acknowledgements", () => {
    assert.equal(canProceedForStep(baseCanProceed({ step: 6 })), true);
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 6, signedName: "" })),
      false
    );
    assert.equal(
      canProceedForStep(baseCanProceed({ step: 6, agreementAckGps: false })),
      false
    );
  });
});

describe("isVehicleBookedForSelection / overlap helpers", () => {
  const ranges = [
    {
      pickupDate: "2026-06-10",
      returnDate: "2026-06-12",
      pickupTime: "10:00",
      returnTime: "10:00",
    },
  ];

  it("delegates to rangesConflictWithSelection", () => {
    assert.equal(
      isVehicleBookedForSelection("v1", { v1: ranges }, "2026-06-12", "2026-06-14", "09:30", "10:00"),
      true
    );
    assert.equal(
      isVehicleBookedForSelection("v1", { v1: ranges }, "2026-06-12", "2026-06-14", "12:00", "10:00"),
      false
    );
  });

  it("matches booked-ranges buffer behavior", () => {
    assert.equal(
      rangesConflictWithSelection(ranges, "2026-06-12", "2026-06-14", "09:30", "10:00"),
      isVehicleBookedForSelection("v1", { v1: ranges }, "2026-06-12", "2026-06-14", "09:30", "10:00")
    );
  });
});

describe("booking form accessibility (quality review #2)", () => {
  it("customer fields have linked labels and autofill hints", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/app/booking/steps/customer-step.tsx", "utf8");
    for (const [id, ac] of [["booking-name", "name"], ["booking-email", "email"], ["booking-phone", "tel"]]) {
      assert.ok(src.includes(`htmlFor="${id}"`), `label for ${id}`);
      assert.ok(src.includes(`id="${id}"`), `input ${id}`);
      assert.ok(src.includes(`autoComplete="${ac}"`), `autocomplete ${ac}`);
    }
  });

  it("date and time picker buttons are named by their labels", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/app/booking/steps/dates-step.tsx", "utf8");
    for (const key of ["pickup-date", "pickup-time", "return-date", "return-time"]) {
      assert.ok(src.includes(`aria-labelledby="booking-${key}-label booking-${key}"`), key);
    }
  });
});

describe("getProceedHint", () => {
  it("is null exactly when steps 3-6 can proceed", () => {
    const cases: Partial<CanProceedInput>[] = [
      { step: 3 },
      { step: 3, uninsuredAck: true },
      { step: 4 },
      { step: 4, details: { name: "", email: "", phone: "", dob: "" } },
      { step: 4, details: { name: "A", email: "bad", phone: "1", dob: "1990-01-01" } },
      { step: 4, details: { name: "A", email: "a@b.co", phone: "1", dob: "2020-01-01" } },
      { step: 5, idDocumentUrl: null },
      { step: 5, idDocumentUrl: null, idOnFile: true },
      { step: 5, uploadingId: true },
      { step: 6 },
      { step: 6, agreementAckGps: false, signedName: " ", agreementSignatures: {} },
    ];
    for (const c of cases) {
      const input = baseCanProceed(c);
      assert.equal(getProceedHint(input) === null, canProceedForStep(input), JSON.stringify(c));
    }
  });

  it("names what is missing", () => {
    assert.equal(
      getProceedHint(baseCanProceed({ step: 4, details: { name: "A", email: "", phone: "", dob: "" } })),
      "Add your email, phone and date of birth to continue.",
    );
    assert.equal(
      getProceedHint(baseCanProceed({ step: 6, signedName: "", agreementSignatures: {} })),
      "To continue, type your full legal name and apply your signature.",
    );
    assert.equal(getProceedHint(baseCanProceed({ step: 1, searchDates: { ...baseSearchDates, pickup: "" } })), null);
  });
});

describe("searchDatesFromQuery", () => {
  it("accepts two real days in order", () => {
    assert.deepEqual(searchDatesFromQuery("2099-07-01", "2099-07-03"), baseSearchDates);
  });
  it("ignores missing, invalid or reversed dates", () => {
    assert.equal(searchDatesFromQuery(null, "2099-07-03"), null);
    assert.equal(searchDatesFromQuery("2099-02-31", "2099-07-03"), null);
    assert.equal(searchDatesFromQuery("2099-07-03", "2099-07-01"), null);
  });
});

describe("pickupDateFromQuery", () => {
  it("keeps a real pickup day and drops anything else", () => {
    assert.equal(pickupDateFromQuery("2099-07-01"), "2099-07-01");
    assert.equal(pickupDateFromQuery("2099-02-31"), null);
    assert.equal(pickupDateFromQuery(null), null);
  });
});
