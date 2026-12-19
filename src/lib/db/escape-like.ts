/**
 * Escape LIKE/ILIKE wildcards so `.ilike(col, escapeLike(value))` is a
 * case-insensitive EXACT match. "_" is common in emails and would otherwise
 * match any character (e.g. "j_hn@x.com" would also match "john@x.com").
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
