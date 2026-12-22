import { libraryBooks, positions } from './books';
import type { AuthInfo, Overview } from './contract';
import { asCaller } from './tools';

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Bunko's card on Hina's home screen. Reads only. */
export function overview({ auth }: { auth: AuthInfo }): Promise<Overview> {
  return asCaller(auth, async () => {
    const books = await libraryBooks(auth.userId);
    if (books.length === 0) {
      return {
        headline: 'Your shelves are empty',
        actions: [{ label: 'Add a book', say: 'add a book to my shelf' }],
        remark: 'Tell me what you are reading and I will keep your place.',
      };
    }
    const reading = books.filter((book) => book.status === 'READING');
    const waiting = books.filter((book) => book.status === 'WANT_TO_READ').length;
    const at = await positions(auth.userId, reading.map((book) => book.id));
    const headline = reading.length
      ? `${count(reading.length, 'book', 'books')} on the go, ${waiting} waiting`
      : `${count(books.length, 'book', 'books')} on your shelves, ${waiting} waiting`;
    const first = reading.find((book) => at.has(book.id)) ?? reading[0];
    const remark = first
      ? at.has(first.id)
        ? `${first.title} is waiting at ${at.get(first.id)}.`
        : `${first.title} is waiting for you.`
      : waiting
        ? 'Nothing open just now. Shall I pick the next one?'
        : 'All caught up. Time for a new book?';
    return {
      headline,
      items: reading.slice(0, 5).map((book) => ({
        title: clip(book.title, 80),
        ...(at.has(book.id) || book.authors[0] ? { detail: clip(at.get(book.id) ?? book.authors[0] ?? '', 80) } : {}),
      })),
      actions: [
        { label: 'What next?', say: 'what should I read next' },
        { label: 'Lately', say: 'what did I read lately' },
        { label: 'My shelves', say: 'show my books' },
      ],
      remark: clip(remark, 120),
    };
  });
}
