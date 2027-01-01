import { prisma } from '../config/prisma';
import { listWorks } from '../modules/library/library.service';
import { problem } from './errors';

// Looking books up the way a person names them, for Hina's tools and home card.

export type Book = Awaited<ReturnType<typeof listWorks>>['items'][number];

export async function libraryBooks(userId: string, q?: string): Promise<Book[]> {
  const books: Book[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const { items, total } = await listWorks(userId, { q, page, pageSize: 100 });
    books.push(...items);
    if (books.length >= total || items.length === 0) break;
  }
  return books;
}

const plain = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');

export const sameTitle = (a: string, b: string) => plain(a) === plain(b);

/** The one book in the library a title means, or null when it has none like it. Several is an error to ask about. */
export async function findBook(userId: string, title: string): Promise<Book | null> {
  const matches = await libraryBooks(userId, title);
  const exact = matches.filter((book) => sameTitle(book.title, title));
  const candidates = exact.length > 0 ? exact : matches;
  if (candidates.length > 1) {
    const names = candidates
      .slice(0, 5)
      .map((book) => (book.authors[0] ? `${book.title} by ${book.authors[0]}` : book.title))
      .join('; ');
    throw problem(409, 'ambiguous_title', `More than one book matches "${title}": ${names}. Which one?`);
  }
  return candidates[0] ?? null;
}

export async function requireBook(userId: string, title: string): Promise<Book> {
  const book = await findBook(userId, title);
  if (!book) throw problem(404, 'book_not_found', `"${title}" isn't in your library yet. Add it to your shelf first.`);
  return book;
}

/** Where the reader is in each of these books, in the words they would use ("page 120"). */
export async function positions(userId: string, workIds: string[]): Promise<Map<string, string>> {
  const journeys = await prisma.readingJourney.findMany({
    where: { userId, workId: { in: workIds } },
    include: { canonicalPosition: true },
  });
  const found = new Map<string, string>();
  for (const journey of journeys) {
    const at = journey.canonicalPosition;
    const label = at?.pageNumber ? String(at.pageNumber) : (at?.chapterLabel ?? null);
    if (label) found.set(journey.workId, describePosition(label));
  }
  return found;
}

export const describePosition = (position: string) => (/^\d+$/.test(position) ? `page ${position}` : position);
