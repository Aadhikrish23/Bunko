import type { ReadingStatus, Work } from '../../lib/api/types';
import { fuzzyMatches } from '../../lib/fuzzy-match';

/**
 * Which of a shelf's books survive the page-level status filter and search (T-116). A query that
 * matches the shelf's own name keeps all of that shelf's books (still subject to the status
 * filter), so typing "sci" finds the "Sci-Fi" shelf as well as titles and authors containing it.
 */
export function filterShelfWorks(
  works: Work[],
  shelfName: string,
  statusFilter: ReadingStatus | 'all',
  query: string,
): Work[] {
  const q = query.trim().toLowerCase();
  const nameMatches = q !== '' && shelfName.toLowerCase().includes(q);
  return works.filter((w) => {
    if (statusFilter !== 'all' && w.status !== statusFilter) return false;
    if (!q || nameMatches) return true;
    // Forgiving of a typo, like the search box above the bookcase ("klra sun" finds Klara and the Sun).
    return fuzzyMatches(query, w.title, ...w.authors);
  });
}
