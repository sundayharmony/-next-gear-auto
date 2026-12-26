import type { Metadata } from "next";

// Private per-booking upload link: keep it out of search results.
export const metadata: Metadata = {
  title: "Trip Photos",
  description: "Upload before and after photos for your NextGearAuto trip.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function TripPhotosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
