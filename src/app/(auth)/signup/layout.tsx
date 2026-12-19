import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create Account",
  description: "Create a NextGearAuto account to book and manage car rentals in Jersey City.",
  robots: { index: false, follow: true },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
