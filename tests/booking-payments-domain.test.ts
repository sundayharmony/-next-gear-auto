import test from "node:test";
import assert from "node:assert/strict";
import { parsePaymentAmount, sumBookingPaymentAmounts } from "@/lib/bookings/payments";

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
