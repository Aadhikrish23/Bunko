import type { ReadingStatus, Work } from '../../lib/api/types';

export type SortOption = 'title' | 'author' | 'addedAt' | 'status' | 'rating';

export const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'author', label: 'Author' },
  { value: 'addedAt', label: 'Date added' },
  { value: 'status', label: 'Status' },
  { value: 'rating', label: 'Rating' },
];

/** What the direction button says for each arrangement: [as arranged, once reversed]. */
export const SORT_DIRECTION_LABELS: Record<SortOption, [string, string]> = {
  title: ['A → Z', 'Z → A'],
  author: ['A → Z by surname', 'Z → A by surname'],
  addedAt: ['Newest first', 'Oldest first'],
  status: ['Reading first', 'Finished first'],
  rating: ['Highest first', 'Lowest first'],
};

// Reading-progress order, not alphabetical — a "sort by status" is meant
// to read like a shelf of to-read, then in-progress, then done.
const STATUS_SORT_RANK: Record<ReadingStatus, number> = {
  READING: 0,
  WANT_TO_READ: 1,
  FINISHED: 2,
  DID_NOT_FINISH: 3,
};

// "Ursula K. Le Guin" files under L, "Ludwig van Beethoven" under V: a particle before the last
// word belongs to the surname (R13-08).
const SURNAME_PARTICLES = new Set(['le', 'la', 'de', 'del', 'della', 'di', 'da', 'du', 'van', 'von', 'der', 'den', 'al', 'el', 'bin', 'ibn']);

function surnameKey(author: string | undefined): string {
  const name = (author ?? '').trim();
  const words = name.split(/\s+/);
  let start = Math.max(0, words.length - 1);
  while (start > 1 && SURNAME_PARTICLES.has(words[start - 1]!.toLowerCase())) start -= 1;
  return `${words.slice(start).join(' ')} ${name}`;
}

/** "The Hobbit" files under H: a leading article doesn't count. */
export function titleSortKey(title: string): string {
  return title.trim().replace(/^(the|a|an)\s+/i, '');
}

export function sortWorksForOption(works: Work[], option: SortOption): Work[] {
  const sorted = [...works];
  switch (option) {
    case 'title':
      sorted.sort((a, b) => titleSortKey(a.title).localeCompare(titleSortKey(b.title)));
      break;
    case 'author':
      // By surname, the way a library files authors: "Madeline Miller" sits under M (R12-04).
      sorted.sort((a, b) => surnameKey(a.authors[0]).localeCompare(surnameKey(b.authors[0])));
      break;
    case 'addedAt':
      sorted.sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
      break;
    case 'status':
      sorted.sort((a, b) => STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status]);
      break;
    case 'rating':
      sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
      break;
  }
  return sorted;
}
