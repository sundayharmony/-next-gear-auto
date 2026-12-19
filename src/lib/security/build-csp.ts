const SITE_ORIGINS = [
  "https://rentnextgearauto.com",
  "https://www.rentnextgearauto.com",
];

/**
 * Per-request CSP for HTML responses. Nonce is generated in src/proxy.ts and
 * forwarded as the x-nonce request header for Next.js script/style tagging.
 */
export function buildContentSecurityPolicy(
  nonce: string,
  isDev: boolean,
  opts: { ocr?: boolean } = {},
): string {
  // Only the admin ID-scan and Tickets pages load the in-browser OCR library (pinned version, from jsDelivr).
  // strict-dynamic is dropped there so the OCR worker's importScripts from that host is allowed.
  const ocr = opts.ocr === true;
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    "https://js.stripe.com",
    "https://maps.googleapis.com",
    "https://www.googletagmanager.com",
    "https://www.instagram.com",
    "https://*.instagram.com",
    "https://va.vercel-scripts.com",
    ...(ocr ? ["https://cdn.jsdelivr.net", "'wasm-unsafe-eval'", "blob:"] : []),
    ...(isDev ? ["'unsafe-eval'"] : []),
  ]
    .filter((v) => !(ocr && v === "'strict-dynamic'"))
    .join(" ");

  // No nonce here on purpose: when a nonce is present, browsers ignore 'unsafe-inline',
  // which blocks every server-rendered style="" attribute (React inline styles, Radix,
  // Recharts) and they are never re-applied on hydration. Scripts stay nonce-locked.
  const styleSrc = [
    "'self'",
    "'unsafe-inline'",
    "https://fonts.googleapis.com",
  ].join(" ");

  const imgSrc = [
    "'self'",
    "data:",
    "blob:",
    ...SITE_ORIGINS,
    "https://images.unsplash.com",
    "https://via.placeholder.com",
    "https://maps.googleapis.com",
    "https://maps.gstatic.com",
    "https://*.gstatic.com",
    "https://*.stripe.com",
    "https://*.supabase.co",
    "https://*.cdninstagram.com",
    "https://*.fbcdn.net",
    "https://*.instagram.com",
  ].join(" ");

  const connectSrc = [
    "'self'",
    "blob:",
    ...SITE_ORIGINS,
    "https://api.stripe.com",
    "https://checkout.stripe.com",
    "https://*.supabase.co",
    "https://maps.googleapis.com",
    "https://maps.gstatic.com",
    "https://places.googleapis.com",
    "https://*.instagram.com",
    "https://vitals.vercel-insights.com",
    "https://va.vercel-scripts.com",
    ...(ocr ? ["https://cdn.jsdelivr.net"] : []),
  ].join(" ");

  const frameSrc = [
    "'self'",
    "https://js.stripe.com",
    "https://checkout.stripe.com",
    "https://www.google.com",
    "https://maps.google.com",
    "https://www.instagram.com",
    "https://*.instagram.com",
  ].join(" ");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    `img-src ${imgSrc}`,
    "font-src 'self' https://fonts.gstatic.com",
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ];

  if (!isDev) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

/** HTML/document routes get nonce CSP; APIs and static assets do not. */
/**
 * Pages that may load the in-browser OCR library. Every admin page gets it, not only ID Scan and
 * Tickets: the CSP comes from the page the browser first loaded, so opening Tickets from the admin
 * sidebar (a client-side navigation) keeps the CSP of the page you started on. Without the OCR
 * allowances there the reader's WebAssembly is blocked and the upload spins forever.
 */
export function pageNeedsOcrCsp(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export function shouldApplyDocumentCsp(pathname: string): boolean {
  if (pathname.startsWith("/api/")) return false;
  if (pathname.startsWith("/_next/")) return false;
  if (pathname === "/favicon.ico") return false;
  if (pathname === "/icon.png" || pathname === "/apple-icon.png") return false;
  if (pathname === "/robots.txt" || pathname === "/sitemap.xml") return false;
  if (pathname === "/manifest.json") return false;
  if (pathname.startsWith("/images/")) return false;
  return true;
}
