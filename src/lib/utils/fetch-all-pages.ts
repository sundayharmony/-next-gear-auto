/** Safety stop so a server that ignores the page number can't loop forever. */
const MAX_PAGES = 200;

/**
 * Loads every page of a list. List endpoints return only the newest rows by default, so a total
 * added up from one plain request quietly leaves out everything older.
 */
export async function fetchAllPages<T>(
  loadPage: (page: number) => Promise<T[]>,
  pageSize: number
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const rows = await loadPage(page);
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}
