/**
 * Bump when legal/business terms change; stored on signed bookings.
 * Kept in its own file with no Node imports so client components can use it
 * without pulling the `crypto` polyfill into the browser bundle.
 */
export const AGREEMENT_VERSION = "2026-11-20";
