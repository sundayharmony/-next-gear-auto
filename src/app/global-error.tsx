"use client";

import type { CSSProperties } from "react";
import { CONTACT_INFO } from "@/lib/constants";

/**
 * Last-resort boundary for errors thrown by the root layout itself
 * (app/error.tsx can't catch those). It replaces the whole document, so it
 * renders its own <html>/<body> and uses inline styles: the root layout's
 * stylesheet and fonts may not be loaded here.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const phoneHref = `tel:${CONTACT_INFO.phone.replace(/[^\d+]/g, "")}`;
  const button: CSSProperties = {
    display: "inline-block",
    padding: "10px 18px",
    borderRadius: 10,
    fontSize: 15,
    fontWeight: 600,
    textDecoration: "none",
    cursor: "pointer",
  };
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          background: "#f6f5fb",
          color: "#1c1830",
        }}
      >
        <main style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: 26, margin: "0 0 12px" }}>Something went wrong</h1>
          <p style={{ margin: 0, color: "#4b4760", lineHeight: 1.5 }}>
            The page couldn&apos;t load. Your booking data is safe. Please try again, or call us at{" "}
            <a href={phoneHref} style={{ color: "#5b21b6", fontWeight: 600, whiteSpace: "nowrap" }}>
              {CONTACT_INFO.phone}
            </a>
            .
          </p>
          {error.digest && (
            <p style={{ marginTop: 8, fontSize: 12, color: "#4b4760" }}>Error ID: {error.digest}</p>
          )}
          <div style={{ marginTop: 24, display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={reset}
              style={{ ...button, border: "none", background: "#6d28d9", color: "#fff" }}
            >
              Try again
            </button>
            {/* Full reload on purpose: client navigation would reuse the broken layout. */}
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              style={{ ...button, border: "1px solid #c9c4dc", color: "#1c1830", background: "#fff" }}
            >
              Back to home
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
