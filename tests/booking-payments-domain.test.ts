import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isCheckoutSessionPaid, parsePaymentAmount, sumBookingPaymentAmounts } from "@/lib/bookings/payments";

test("sumBookingPaymentAmounts sums rows", () => {
  assert.equal(sumBookingPaymentAmounts([{ amount: 10 }, { amount: 2.5 }, { amount: null }]), 12.5);
  assert.equal(sumBookingPaymentAmounts([]), 0);
});

test("parsePaymentAmount accepts clean amounts and rounds to cents", () => {
  assert.equal(parsePaymentAmount("125"), 125);
  assert.equal(parsePaymentAmount(" 49.999 "), 50);
  assert.equal(parsePaymentAmount(12.345), 12.35);
  assert.equal(parsePaymentAmount("100000"), 100000);
});

test("parsePaymentAmount rejects partial, infinite, empty and out-of-range values", () => {
  for (const bad of ["12abc", "Infinity", "", "  ", "0", "-5", "0.001", "100000.01", null, undefined, {}, Number.NaN]) {
    assert.equal(parsePaymentAmount(bad), null, String(bad));
  }
});

test("isCheckoutSessionPaid only accepts settled sessions", () => {
  assert.equal(isCheckoutSessionPaid({ payment_status: "paid" }), true);
  assert.equal(isCheckoutSessionPaid({ payment_status: "no_payment_required" }), true);
  assert.equal(isCheckoutSessionPaid({ payment_status: "unpaid" }), false);
  assert.equal(isCheckoutSessionPaid({}), false);
});

test("trip extension does not record a payment before the Stripe link is paid", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src/app/api/bookings/extend/route.ts"), "utf8");
  // The Stripe webhook records extension payments once paid (stripe_session:<id>).
  assert.equal(/from\("booking_payments"\)\s*\.insert/.test(src), false);
});
