/**
 * Bump when legal/business terms change; stored on signed bookings.
 * Kept free of Node imports so client components can read it without pulling
 * the `crypto` polyfill (~450 kB) into the browser bundle.
 */
export const AGREEMENT_VERSION = "2026-11-20";
