/**
 * Reviews used to be saved HTML-escaped ("&amp;", "&#39;"), and React escapes again when it
 * renders, so a review saying "car & driver" showed "car &amp; driver". New reviews are saved
 * as typed; this turns older rows back into plain text, in one pass so "&amp;lt;" stays "&lt;".
 */
const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&#96;": "`",
};

export function readStoredReviewText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/&(?:amp|lt|gt|quot|#39|#x27|#96);/g, (m) => ENTITIES[m] ?? m);
}
