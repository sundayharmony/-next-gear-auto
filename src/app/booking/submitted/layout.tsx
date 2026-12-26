import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Booking Request Received",
  description: "Your NextGearAuto booking request was received and is awaiting approval.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function BookingSubmittedLayout({ children }: { children: React.ReactNode }) {
  return children;
}
