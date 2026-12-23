/** Comparable title: case, punctuation and a leading article do not make it another book. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');

const surnames = (authors: string[]) => authors.map((a) => plain(a).split(' ').pop() ?? '').filter(Boolean);

/** A book the reader already has that looks like the one being added. */
export function findDuplicate<T extends { title: string; authors: string[]; seriesName?: string | null }>(
  owned: T[],
  title: string,
  authors: string[],
): T | undefined {
  const wanted = plain(title);
  const by = surnames(authors);
  return owned.find((book) => {
    const sameName = plain(book.title) === wanted || plain(book.seriesName ?? '') === wanted;
    const theirs = surnames(book.authors);
    return wanted !== '' && sameName && (by.length === 0 || theirs.length === 0 || by.some((name) => theirs.includes(name)));
  });
}
