import { permanentRedirect } from "next/navigation";

// Old blog post URLs moved to the Instagram feed page for good (308)
export default function BlogPostRedirect() {
  permanentRedirect("/instagram");
}
