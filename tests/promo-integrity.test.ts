import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { calculatePricing } from "@/lib/utils/price-calculator";
import {
  confirmFreeBooking,
  isPromoExpired,
  validatePromoEligibility,
  redeemBookingPromo,
  validateAndApplyPromo,
  type PromoCodeRow,
} from "@/lib/promo-codes/promo-integrity";
import {
  clampCreditApplication,
} from "@/lib/referrals/customer-credits";
import { REFERRAL_DISCOUNT_PERCENT } from "@/lib/referrals/referral-codes";

const root = process.cwd();
const basePromo: PromoCodeRow = {
  code: "SAVE20",
  discount_type: "percentage",
  discount_value: 20,
  min_booking_amount: 0,
  max_uses: 10,
  used_count: 0,
  expires_at: null,
  description: "Save twenty percent",
  is_active: true,
};

test("checkout promo discount is derived from server promo values", () => {
  const pricing = calculatePricing(24, 100, []);
  const result = validateAndApplyPromo(pricing, basePromo);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.pricing.discount?.discountAmount, 22);
  assert.equal(result.pricing.discount?.code, "SAVE20");
});

test("checkout promo rechecks minimum booking amount", () => {
  const pricing = calculatePricing(4, 60, []);
  const result = validateAndApplyPromo(pricing, {
    ...basePromo,
    min_booking_amount: 100,
  });

  assert.deepEqual(result, {
    ok: false,
    message: "Minimum booking amount of $100 required",
  });
});

test("promo redemption delegates to the atomic booking RPC", async () => {
  let calledWith: unknown;
  const supabase = {
    rpc: async (name: "redeem_booking_promo", args: { p_booking_id: string }) => {
      calledWith = { name, args };
      return { error: null };
    },
  };

  await redeemBookingPromo(supabase, "bk123");
  assert.deepEqual(calledWith, {
    name: "redeem_booking_promo",
    args: { p_booking_id: "bk123" },
  });
});

test("free bookings confirm and redeem through one atomic RPC", async () => {
  let calledWith: unknown;
  const supabase = {
    rpc: async (name: "confirm_free_booking", args: { p_booking_id: string }) => {
      calledWith = { name, args };
      return { data: true, error: null };
    },
  };

  await confirmFreeBooking(supabase, "bk-free");
  assert.deepEqual(calledWith, {
    name: "confirm_free_booking",
    args: { p_booking_id: "bk-free" },
  });
});

test("checkout persists only server-derived promo accounting fields", () => {
  const checkout = fs.readFileSync(
    path.join(root, "src/app/api/checkout/route.ts"),
    "utf8",
  );

  assert.match(checkout, /promo_code: appliedPromoCode/);
  assert.match(checkout, /discount_amount: appliedDiscountAmount/);
  assert.doesNotMatch(checkout, /\.eq\("id", promo\.id\)/);
  assert.doesNotMatch(checkout, /discountAmount,\s*\n/);
});

test("referral promo blocks self-referral for logged-in owner", () => {
  const pricing = calculatePricing(24, 100, []);
  const referralPromo: PromoCodeRow = {
    code: "REF-ABC12345",
    discount_type: "percentage",
    discount_value: REFERRAL_DISCOUNT_PERCENT,
    min_booking_amount: 0,
    max_uses: null,
    used_count: 0,
    expires_at: null,
    description: "Refer a friend",
    is_active: true,
    promo_type: "referral",
    owner_customer_id: "cust_123",
  };

  const result = validateAndApplyPromo(pricing, referralPromo, new Date(), {
    customerId: "cust_123",
  });

  assert.deepEqual(result, {
    ok: false,
    message: "You cannot use your own referral code",
  });
});

test("referral promo applies 7.5 percent for other customers", () => {
  const pricing = calculatePricing(24, 100, []);
  const referralPromo: PromoCodeRow = {
    code: "REF-ABC12345",
    discount_type: "percentage",
    discount_value: REFERRAL_DISCOUNT_PERCENT,
    min_booking_amount: 0,
    max_uses: null,
    used_count: 0,
    expires_at: null,
    description: "Refer a friend",
    is_active: true,
    promo_type: "referral",
    owner_customer_id: "cust_owner",
  };

  const result = validateAndApplyPromo(pricing, referralPromo, new Date(), {
    customerId: "cust_friend",
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.pricing.discount?.discountAmount, 8.25);
});

test("account credit application clamps to balance and total due", () => {
  assert.equal(clampCreditApplication(50, 30, 100), 30);
  assert.equal(clampCreditApplication(50, 80, 40), 40);
  assert.equal(clampCreditApplication(-5, 80, 40), 0);
});

test("checkout persists credit_applied and blocks self-referral after customer match", () => {
  const checkout = fs.readFileSync(
    path.join(root, "src/app/api/checkout/route.ts"),
    "utf8",
  );

  assert.match(checkout, /credit_applied: creditApplied/);
  assert.match(checkout, /You cannot use your own referral code/);
  assert.match(checkout, /getCustomerCreditBalance/);
  assert.match(checkout, /creditToApply/);
});

test("referral SQL awards credit and spends applied credit idempotently", () => {
  const migration = fs.readFileSync(
    path.join(root, "supabase-referral-credits.sql"),
    "utf8",
  );

  assert.match(migration, /promo_type = 'referral'/);
  assert.match(migration, /customer_credit_ledger/);
  assert.match(migration, /referral_reward/);
  assert.match(migration, /booking_redemption/);
  assert.match(migration, /credit_spent = false/);
  assert.match(migration, /referral_credit_awarded = false/);
});

test("set-password and signup issue referral codes", () => {
  const setPassword = fs.readFileSync(
    path.join(root, "src/app/api/auth/set-password/route.ts"),
    "utf8",
  );
  const signup = fs.readFileSync(
    path.join(root, "src/app/api/auth/route.ts"),
    "utf8",
  );

  assert.match(setPassword, /ensureReferralCodeForCustomer/);
  assert.match(signup, /ensureReferralCodeForCustomer/);
});

test("redemption SQL increments by promo code and is idempotent per booking", () => {
  const migration = fs.readFileSync(
    path.join(root, "supabase-promo-redemption-integrity.sql"),
    "utf8",
  );

  assert.match(migration, /WHERE code = booking_promo_code/);
  assert.match(migration, /promo_redemption_counted = false/);
  assert.match(migration, /SET used_count = COALESCE\(used_count, 0\) \+ 1/);
  assert.match(migration, /SET promo_redemption_counted = true/);
  assert.match(migration, /PERFORM redeem_booking_promo\(p_booking_id\)/);
});

test("date-only promo expiry lasts through the end of that day in New Jersey", () => {
  const promo = { ...basePromo, expires_at: "2026-12-31" };
  // 9 PM Eastern on Dec 31 (02:00 UTC Jan 1): still valid
  assert.equal(validatePromoEligibility(promo, 100, new Date("2027-01-01T02:00:00Z")).ok, true);
  // 12:30 AM Eastern on Jan 1: expired
  assert.equal(validatePromoEligibility(promo, 100, new Date("2027-01-01T05:30:00Z")).ok, false);
  // Full timestamps keep their exact instant
  const timed = { ...basePromo, expires_at: "2026-12-31T12:00:00Z" };
  assert.equal(validatePromoEligibility(timed, 100, new Date("2026-12-31T11:59:00Z")).ok, true);
  assert.equal(validatePromoEligibility(timed, 100, new Date("2026-12-31T12:01:00Z")).ok, false);
});

test("isPromoExpired: a date-only expiry lasts through that New York day", () => {
  // 2026-12-21 00:30 UTC is still Dec 20, 7:30 PM in New York.
  const evening = new Date("2026-12-21T00:30:00Z");
  assert.equal(isPromoExpired("2026-12-21", evening), false);
  assert.equal(isPromoExpired("2026-12-20", evening), false);
  assert.equal(isPromoExpired("2026-12-19", evening), true);
});
