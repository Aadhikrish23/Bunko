import { prisma } from '../../config/prisma';
import { logger } from '../../lib/logger';
import { cleanIsbn } from './search-helpers';
import { queryCoverage, type MetadataCandidate } from './metadata.service';
import { catalogueKey, cleanAuthor, cleanTitle, qualityScore, saneYear } from './catalogue-clean';

export { catalogueKey };

/**
 * Our own catalogue (T-175). Every book the web search or an open catalogue finds is kept here, so the next search
 * for it needs no outside call: a Tamil novel costs one web search, once. Only sources whose data may be kept are
 * stored (the web pages' facts, Open Library, Inventaire, Wikipedia/Wikidata); Google Books and Hardcover results
 * are shown but never stored, because their terms do not allow building a copy of their catalogue. Every record is
 * cleaned first (catalogue-clean.ts): a record without a usable title is not stored.
 */
const STORED_SOURCES = new Set(['web', 'open-library', 'inventaire', 'wikipedia', 'wikidata']);
/** An entry not seen for this long is searched for again instead of trusted. */
export const FRESH_DAYS = 180;
const MAX_SAVED_PER_SEARCH = 12;
/** Languages the outside catalogues cover badly: a book held in one of them answers a search by itself. */
const WEAKLY_COVERED = new Set(['tam', 'hin', 'mal', 'tel', 'kan', 'ben', 'mar', 'guj', 'pan', 'urd', 'san', 'sin', 'nep']);

/** A web result is "confirmed" once an ISBN resolved to the book; an open catalogue's entry always is. */
export function isConfirmed(candidate: MetadataCandidate): boolean {
  if (candidate.externalSource !== 'web') return true;
  return !candidate.externalId.startsWith('web:');
}

interface Savable {
  title: string; authors: string[]; externalSource: string; externalId: string; coverImageUrl?: string | null;
  firstPublishYear?: number | null; language?: string | null; pageCount?: number | null; publisher?: string | null;
  description?: string | null; genres?: string[]; confirmed: boolean;
}

/** Cleans and stores one book; returns true when it was new to the catalogue. Never throws. */
async function saveOne(c: Savable): Promise<boolean> {
  const title = cleanTitle(c.title);
  const authors = [...new Set(c.authors.map(cleanAuthor).filter((a): a is string => !!a))].slice(0, 4);
  if (!title || authors.length === 0) return false;
  const titleKey = catalogueKey(title);
  const authorKey = catalogueKey(authors[0]!);
  if (!titleKey || !authorKey) return false;
  const isbn = cleanIsbn(c.externalId) ?? null;
  const data = {
    isbn, title, authors,
    language: c.language ?? null,
    firstPublishYear: saneYear(c.firstPublishYear),
    pageCount: c.pageCount && c.pageCount > 0 && c.pageCount < 20000 ? c.pageCount : null,
    publisher: c.publisher?.trim().slice(0, 120) || null,
    description: c.description ?? null,
    coverImageUrl: c.coverImageUrl ?? null,
    genres: c.genres ?? [],
    source: c.externalSource, sourceId: c.externalId, confirmed: c.confirmed,
    lastCheckedAt: new Date(),
  };
  try {
    const existing = await prisma.catalogueBook.findUnique({ where: { titleKey_authorKey: { titleKey, authorKey } } });
    if (!existing) {
      await prisma.catalogueBook.create({ data: { titleKey, authorKey, ...data, quality: qualityScore(data) } });
      return true;
    }
    // Keep what is already known; a confirmed entry is never replaced by an unconfirmed one.
    const merged = {
      isbn: existing.isbn ?? data.isbn,
      firstPublishYear: existing.firstPublishYear ?? data.firstPublishYear,
      pageCount: existing.pageCount ?? data.pageCount,
      publisher: existing.publisher ?? data.publisher,
      description: existing.description ?? data.description,
      coverImageUrl: existing.coverImageUrl ?? data.coverImageUrl,
      genres: existing.genres.length ? existing.genres : data.genres,
    };
    await prisma.catalogueBook.update({
      where: { id: existing.id },
      data: {
        lastCheckedAt: data.lastCheckedAt,
        language: existing.language ?? data.language,
        ...merged,
        quality: qualityScore({ ...merged, authors: existing.authors }),
        ...(data.confirmed && !existing.confirmed ? { confirmed: true, source: data.source, sourceId: data.sourceId } : {}),
      },
    });
    return false;
  } catch (err) {
    logger.warn({ err }, 'Saving to the local catalogue failed');
    return false;
  }
}

/** Saves what a search found. Never throws: a failed save must not fail the search. */
export async function saveToCatalogue(results: MetadataCandidate[]): Promise<number> {
  let added = 0;
  for (const c of results.filter((r) => STORED_SOURCES.has(r.externalSource)).slice(0, MAX_SAVED_PER_SEARCH)) {
    if (await saveOne({ ...c, confirmed: isConfirmed(c) })) added++;
  }
  return added;
}

export interface LearnedBook {
  title: string; authors: string[]; language?: string | null; firstPublishYear?: number | null; pageCount?: number | null;
  publisher?: string | null; genres?: string[]; coverImageUrl?: string | null; externalSource?: string | null; externalId?: string | null;
}

/**
 * A reader added a book. When we do not hold it, it joins the catalogue (marked unconfirmed, as "reader") so the next
 * reader finds it. Returns true when it was new. Only the book's public details are kept, never anything of the reader's.
 */
export async function learnBook(book: LearnedBook): Promise<boolean> {
  try {
    const stored = book.externalSource && STORED_SOURCES.has(book.externalSource);
    return await saveOne({
      title: book.title, authors: book.authors,
      externalSource: stored ? book.externalSource! : 'reader',
      externalId: stored && book.externalId ? book.externalId : `reader:${catalogueKey(book.title)}`,
      language: book.language ?? null, firstPublishYear: book.firstPublishYear ?? null, pageCount: book.pageCount ?? null,
      publisher: book.publisher ?? null, genres: book.genres ?? [], coverImageUrl: book.coverImageUrl ?? null,
      confirmed: Boolean(stored),
    });
  } catch {
    return false;
  }
}

type Row = Awaited<ReturnType<typeof prisma.catalogueBook.findMany>>[number];

export function rowToCandidate(row: Row): MetadataCandidate {
  return {
    externalSource: row.source,
    externalId: row.sourceId,
    title: row.title,
    authors: row.authors,
    coverImageUrl: row.coverImageUrl,
    firstPublishYear: row.firstPublishYear,
    description: row.description,
    language: row.language,
    pageCount: row.pageCount,
    publisher: row.publisher,
    genres: row.genres,
    ...(row.confirmed ? {} : { unconfirmed: true }),
  };
}

export interface LocalAnswer {
  books: MetadataCandidate[];
  /** True when the books held answer the search by themselves: no outside call is needed. */
  enough: boolean;
}

/**
 * Books we already hold whose title or author contains what was typed. Only entries that hold every typed word in
 * the title (or the author's name) are returned: the most read first, then the fuller record.
 */
export async function searchLocalCatalogue(query: string): Promise<LocalAnswer> {
  const key = catalogueKey(query);
  if (key.length < 3) return { books: [], enough: false };
  try {
    const fresh = new Date(Date.now() - FRESH_DAYS * 24 * 3600 * 1000);
    const rows = await prisma.catalogueBook.findMany({
      where: {
        // Web and reader entries are searched for again after FRESH_DAYS; the bulk-imported open catalogue does not expire.
        AND: [
          { OR: [{ lastCheckedAt: { gte: fresh } }, { source: { in: ['open-library', 'wikidata'] } }] },
          { OR: [{ titleKey: { contains: key } }, { authorKey: { contains: key } }] },
        ],
      },
      take: 60,
    });
    const scored = rows
      .map((row) => ({ row, score: queryCoverage(query, row.title, row.authors) }))
      .filter((r) => r.score >= 0.8)
      .sort((a, b) => b.score - a.score || b.row.readers - a.row.readers || b.row.quality - a.row.quality)
      .slice(0, 12);
    // Enough on its own: a book the web search found (costly to find again), or one in a language the catalogues cover badly.
    const enough = scored.some(
      ({ row }) =>
        row.confirmed &&
        queryCoverage(query, row.title, []) >= 0.8 &&
        (row.source === 'web' || row.languages.some((l) => WEAKLY_COVERED.has(l))),
    );
    return { books: scored.map((r) => rowToCandidate(r.row)), enough };
  } catch (err) {
    logger.warn({ err }, 'Local catalogue search failed');
    return { books: [], enough: false };
  }
}
