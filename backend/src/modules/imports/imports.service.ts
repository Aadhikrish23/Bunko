import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import { logger } from '../../lib/logger';
import { createWork, deleteWork } from '../library/library.service';
import { upsertReview } from '../reviews/reviews.service';
import { createNote } from '../notes/notes.service';
import { assignWorkToShelf, createShelf, listShelves } from '../shelves/shelves.service';
import { redisConnection } from '../../lib/queue';
import type { CreateWorkInput } from '../library/library.schema';
import { parseGoodreadsCsv, type GoodreadsBook } from './goodreads.parser';
import { groupByBook, parseClippings, type KindleBook } from './kindle.parser';

const MAX_ROWS = 5000;

const withoutArticle = (t: string) => t.replace(/^(?:the|a|an)\s+/i, '');
export const titleKey = (t: string) =>
  withoutArticle(t.toLowerCase().replace(/\(.*?\)/g, ' '))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
// "Le Guin, Ursula K." and "Ursula K. Le Guin" both end up as "guin".
export const surnameKey = (a: string) => {
  const name = a.includes(',') ? a.split(',')[0]! : a.trim().split(/\s+/).slice(-1)[0] ?? '';
  return name.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').pop() ?? '';
};

interface OwnBook {
  workId: string;
  title: string;
  surnames: Set<string>;
}

async function ownBooks(userId: string): Promise<OwnBook[]> {
  const rows = await prisma.userWork.findMany({
    where: { userId },
    select: { workId: true, work: { select: { title: true, authors: { select: { author: { select: { name: true } } } } } } },
  });
  return rows.map((r) => ({ workId: r.workId, title: titleKey(r.work.title), surnames: new Set(r.work.authors.map((a) => surnameKey(a.author.name))) }));
}

export function findOwn(books: OwnBook[], title: string, authors: string[]): OwnBook | undefined {
  const key = titleKey(title);
  const mine = authors.map(surnameKey).filter(Boolean);
  return books.find((b) => b.title === key && (mine.length === 0 || b.surnames.size === 0 || mine.some((s) => b.surnames.has(s))));
}

export interface GoodreadsPreview {
  total: number;
  newBooks: number;
  alreadyInLibrary: number;
  rated: number;
  reviewed: number;
  byStatus: Record<string, number>;
  /** The reader's own Goodreads shelves that come along as shelves here. */
  shelves: string[];
  sample: { title: string; author: string; status: string; rating: number | null }[];
}

export interface GoodreadsResult extends GoodreadsPreview {
  added: number;
  failed: number;
}

function readCsv(csv: string): GoodreadsBook[] {
  let books: GoodreadsBook[];
  try {
    books = parseGoodreadsCsv(csv);
  } catch (err) {
    throw new AppError('VALIDATION_ERROR', err instanceof Error ? err.message : 'This file could not be read.');
  }
  if (books.length === 0) throw new AppError('VALIDATION_ERROR', 'No books were found in this file.');
  if (books.length > MAX_ROWS) throw new AppError('VALIDATION_ERROR', `This file has more than ${MAX_ROWS} books; split it and import in parts.`);
  return books;
}

export async function importGoodreads(userId: string, csv: string, commit: boolean): Promise<GoodreadsPreview | GoodreadsResult> {
  const books = readCsv(csv);
  const own = await ownBooks(userId);
  const fresh = books.filter((b) => !findOwn(own, b.title, b.authors));
  const preview: GoodreadsPreview = {
    total: books.length,
    newBooks: fresh.length,
    alreadyInLibrary: books.length - fresh.length,
    rated: fresh.filter((b) => b.rating).length,
    reviewed: fresh.filter((b) => b.review).length,
    shelves: [...new Set(fresh.map((b) => b.shelf).filter((n): n is string => Boolean(n)))].slice(0, 50),
    byStatus: fresh.reduce<Record<string, number>>((m, b) => ({ ...m, [b.status]: (m[b.status] ?? 0) + 1 }), {}),
    sample: fresh.slice(0, 5).map((b) => ({ title: b.title, author: b.authors[0] ?? '', status: b.status, rating: b.rating })),
  };
  if (!commit) return preview;

  let added = 0;
  let failed = 0;
  const undo: UndoRecord = { kind: 'goodreads', at: Date.now(), workIds: [], noteIds: [], shelfIds: [] };
  const shelfByName = new Map((await listShelves(userId)).map((s) => [s.name.toLowerCase(), s.id]));
  const seen = new Set<string>(); // the same book twice in one file
  for (const b of fresh) {
    const key = `${titleKey(b.title)}|${surnameKey(b.authors[0] ?? '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const input = {
        title: b.title,
        authors: b.authors,
        seriesName: b.seriesName,
        publisher: b.publisher,
        pageCount: b.pageCount && b.pageCount <= 100_000 ? b.pageCount : null,
        firstPublishYear: b.firstPublishYear && b.firstPublishYear <= 2200 ? b.firstPublishYear : null,
        externalSource: b.goodreadsId ? 'goodreads' : null,
        externalId: b.goodreadsId,
        status: b.status,
        ...(b.finishedAt ? { finishedAt: new Date(b.finishedAt) } : {}),
      } as unknown as CreateWorkInput;
      const { dto } = await createWork(userId, input);
      undo.workIds.push(dto.id);
      if (b.rating || b.review) await upsertReview(userId, dto.id, { rating: b.rating, body: b.review });
      if (b.shelf) {
        let shelfId = shelfByName.get(b.shelf.toLowerCase());
        if (!shelfId) {
          shelfId = (await createShelf(userId, { name: b.shelf })).id;
          shelfByName.set(b.shelf.toLowerCase(), shelfId);
          undo.shelfIds.push(shelfId);
        }
        await assignWorkToShelf(userId, shelfId, { workId: dto.id });
      }
      added++;
    } catch (err) {
      failed++;
      logger.warn({ err, title: b.title }, 'Goodreads import: a book could not be added');
    }
  }
  await rememberImport(userId, undo);
  return { ...preview, added, failed };
}

// What the latest import added, kept for a day, so "Undo this import" can take back exactly that and nothing else.
interface UndoRecord {
  kind: 'goodreads' | 'kindle';
  at: number;
  workIds: string[];
  noteIds: string[];
  shelfIds: string[];
}
const UNDO_SECONDS = 24 * 60 * 60;
const undoKey = (userId: string) => `imports:last:${userId}`;

async function rememberImport(userId: string, record: UndoRecord): Promise<void> {
  if (record.workIds.length + record.noteIds.length === 0) return;
  await redisConnection.set(undoKey(userId), JSON.stringify(record), 'EX', UNDO_SECONDS).catch((err) => logger.warn({ err }, 'Import undo could not be saved'));
}

export interface UndoResult {
  booksRemoved: number;
  notesRemoved: number;
}

/** Takes back the latest import: its books (with their ratings and reviews), the notes it added and the shelves it made. */
export async function undoLastImport(userId: string): Promise<UndoResult> {
  const raw = await redisConnection.get(undoKey(userId)).catch(() => null);
  if (!raw) throw new AppError('NOT_FOUND', 'There is no recent import to undo. It can be undone for a day after importing.');
  const record = JSON.parse(raw) as UndoRecord;
  const notes = await prisma.note.deleteMany({ where: { userId, id: { in: record.noteIds } } });
  let booksRemoved = 0;
  for (const workId of record.workIds) {
    try {
      await deleteWork(userId, workId);
      booksRemoved++;
    } catch {
      // already removed by hand
    }
  }
  await prisma.review.deleteMany({ where: { userId, workId: { in: record.workIds } } });
  await prisma.note.deleteMany({ where: { userId, workId: { in: record.workIds } } });
  // A shelf the import made, left empty, goes too; one the reader has since filled stays.
  for (const shelfId of record.shelfIds) {
    const left = await prisma.shelfWork.count({ where: { shelfId } });
    if (left === 0) await prisma.shelf.deleteMany({ where: { id: shelfId, userId } });
  }
  await redisConnection.del(undoKey(userId)).catch(() => undefined);
  return { booksRemoved, notesRemoved: notes.count };
}

/** Whether an import can still be undone, and what it was. */
export async function lastImport(userId: string): Promise<{ kind: string; at: number } | null> {
  const raw = await redisConnection.get(undoKey(userId)).catch(() => null);
  if (!raw) return null;
  const { kind, at } = JSON.parse(raw) as UndoRecord;
  return { kind, at };
}

export interface KindlePreview {
  highlights: number;
  books: { title: string; author: string | null; highlights: number; inLibrary: boolean }[];
}

export interface KindleResult extends KindlePreview {
  notesAdded: number;
  booksAdded: number;
  skippedDuplicates: number;
}

function formatNote(text: string, location: string | null): string {
  return `${text}${location ? `\n\n— Kindle, ${/^page/.test(location) ? location : `location ${location}`}` : '\n\n— Kindle'}`.slice(0, 10_000);
}

function readClippings(raw: string): KindleBook[] {
  const books = groupByBook(parseClippings(raw));
  if (books.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'No highlights were found. Choose the "My Clippings.txt" file from your Kindle (its documents folder).');
  }
  return books;
}

export async function importKindle(userId: string, raw: string, commit: boolean, addMissingBooks: boolean): Promise<KindlePreview | KindleResult> {
  const kindle = readClippings(raw);
  const own = await ownBooks(userId);
  const preview: KindlePreview = {
    highlights: kindle.reduce((n, b) => n + b.clippings.length, 0),
    books: kindle.map((b) => ({ title: b.title, author: b.author, highlights: b.clippings.length, inLibrary: Boolean(findOwn(own, b.title, b.author ? [b.author] : [])) })),
  };
  if (!commit) return preview;

  let notesAdded = 0;
  let booksAdded = 0;
  let skippedDuplicates = 0;
  const undo: UndoRecord = { kind: 'kindle', at: Date.now(), workIds: [], noteIds: [], shelfIds: [] };
  for (const book of kindle) {
    let workId = findOwn(own, book.title, book.author ? [book.author] : [])?.workId;
    if (!workId) {
      if (!addMissingBooks) continue;
      try {
        const { dto } = await createWork(userId, { title: book.title, authors: book.author ? [book.author] : [], genres: [] } as unknown as CreateWorkInput);
        workId = dto.id;
        undo.workIds.push(dto.id);
        booksAdded++;
      } catch (err) {
        logger.warn({ err, title: book.title }, 'Kindle import: a book could not be added');
        continue;
      }
    }
    const existing = new Set((await prisma.note.findMany({ where: { userId, workId }, select: { body: true } })).map((n) => n.body));
    for (const c of book.clippings) {
      const body = formatNote(c.text, c.location);
      if (existing.has(body)) {
        skippedDuplicates++;
        continue;
      }
      const note = await createNote(userId, workId, { scope: 'BOOK', body });
      undo.noteIds.push(note.id);
      existing.add(body);
      notesAdded++;
    }
  }
  await rememberImport(userId, undo);
  return { ...preview, notesAdded, booksAdded, skippedDuplicates };
}
