import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { AuthProvider } from "@/lib/context/auth-context";
import { NotificationProvider } from "@/lib/context/notification-context";
import { NotificationToasts } from "@/components/layout/notification-toasts";
import { LayoutShell } from "@/components/layout/layout-shell";
import { Analytics } from "@vercel/analytics/next";
import { generateOrganizationSchema } from "@/lib/utils/schema-generators";
import { SITE_URL } from "@/lib/constants";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  // Fallback face: Apple devices render SF Pro first (see styles/base.css).
  variable: "--font-inter",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "NextGearAuto | Premium Car Rentals in Jersey City, NJ",
    template: "%s | NextGearAuto",
  },
  description:
    "Premium car rentals in Jersey City, NJ at competitive prices. Choose from our well-maintained fleet of compact cars, sedans, SUVs, and trucks.",
  keywords: ["car rental", "vehicle rental", "NextGearAuto", "rent a car", "SUV rental", "truck rental", "Jersey City car rental", "NJ car rental"],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "NextGearAuto",
  },
  icons: {
    icon: [
      { url: "/images/icons/favicon-rounded.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/images/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: "NextGearAuto",
    images: [
      {
        url: `${SITE_URL}/images/logo.png`,
        width: 512,
        height: 512,
        alt: "NextGearAuto - Premium Car Rentals",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f3f1f9",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://maps.googleapis.com" />
      </head>
      <body className={`${inter.variable} min-h-screen flex flex-col`}>
        <script
          type="application/ld+json"
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(generateOrganizationSchema()),
          }}
        />
        <AuthProvider>
          <NotificationProvider>
            <LayoutShell>{children}</LayoutShell>
            <NotificationToasts />
          </NotificationProvider>
        </AuthProvider>
        <Analytics />
      </body>
    </html>
  );
}
