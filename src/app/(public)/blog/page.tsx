import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Blog",
  description:
    "Read our latest blog posts about car rentals, travel tips, and vehicle maintenance. Stay informed about rental best practices.",
  robots: {
    index: false,
    follow: true,
  },
};

// Blog route moved to the Instagram feed page for good (308, so search engines update)
export default function BlogRedirect() {
  permanentRedirect("/instagram");
}
