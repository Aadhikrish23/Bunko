import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import { logger } from '../../lib/logger';
import { env } from '../../config/env';
import { buildBuyLinks, type BuyLink } from './buy-links';
import { platform } from '../../platform';
import { workspaceOf } from '../../platform/scope';
import { PUBLIC_PREFIX } from '../images/images.service';
import { generateSpineArt } from '../images/spine-art-client';
import { learnBook } from '../metadata/local-catalogue';
import { discoverRelatedBooks, fetchWorkDescription, searchBookMetadata, usableSynopsis } from '../metadata/metadata.service';
import { assignWorkToShelf } from '../shelves/shelves.service';
import { detailsOf, patchDetails } from './book-details';
import type { CreateWorkInput, ListWorksQuery, UpdateWorkInput } from './library.schema';

export interface SeriesSiblingDto {
  workId: string;
  title: string;
  coverImageUrl: string | null;
  // Whether the *caller* already has this sibling in their own library —
  // lets the frontend offer "add" for the ones they don't (the actual
  // ask behind "show me the remaining books from that collection").
  inLibrary: boolean;
}

export interface WorkSummaryDto {
  id: string;
  title: string;
  authors: string[];
  status: string;
  // When the reader finished it (SRS §18.2 completion date); null unless Finished.
  finishedAt: Date | null;
  earlierFinishes: Date[];
  // copyId is the caller's own copy of this edition, if one exists yet
  // (null right after an edition is created but before a copy is
  // attached) — exposed so the frontend can start a session or open the
  // reader without a separate lookup (openapi.yaml's EditionResponse
  // didn't originally expose this).
  editions: { id: string; format: string; publisher: string | null; copyId: string | null }[];
  // Null until the first reading session for this work exists (the
  // journey is created lazily). Exposed so the frontend can call
  // continuity's resolve-position (T-035/T-036) without a separate
  // lookup — openapi.yaml's WorkResponse didn't originally expose this.
  journeyId: string | null;
  // Already stored on Work (DATA_MODEL.md §2) but never exposed via
  // openapi.yaml — the shelf UI (T-016 frontend) groups books by these.
  genres: string[];
  seriesName: string | null;
  seriesPosition: number | null;
  volumeSet: boolean;
  shelfIds: string[];
  // Also already stored (set from the Open Library candidate at creation
  // time, ARCHITECTURE.md §11) but never returned — covers appeared only
  // in the "add a book" search results and vanished everywhere after.
  coverImageUrl: string | null;
  // Uploaded or NVIDIA-generated spine art (T-109); null until one exists
  // (the shelf falls back to its deterministic placeholder spine).
  spineImageUrl: string | null;
  backImageUrl: string | null;
  /** Which of the three are this reader's own photos, and so theirs to remove. */
  ownPhotos: ('cover' | 'spine' | 'back')[];
  // Synopsis — stored on Work (DATA_MODEL.md §2), fetched best-effort
  // from Open Library at add time (see fetchWorkDescription).
  description: string | null;
  originalLanguage: string | null;
  language: string | null;
  partsCount: number | null;
  chaptersCount: number | null;
  // From the catalogue entry the book was added from; null when it has none (or the book was added by hand).
  firstPublishYear: number | null;
  pageCount: number | null;
  publisher: string | null;
  // Only populated on a single-work GET, not on list views (avoids an
  // N+1 for every row in a library listing) — see getWork/getUserWorkOrThrow.
  seriesWorks: SeriesSiblingDto[];
  // When this book joined the caller's library (T-111: "date added" sort).
  addedAt: Date;
  // The caller's own rating (SRS §14's Review), if they've left one (T-111: "rating" sort).
  rating: number | null;
}

function userWorkInclude(userId: string) {
  return {
    work: {
      include: {
        authors: { include: { author: true } },
        // On Hina an edition belongs to a workspace (standalone: one per reader), so that is the whole filter.
        editions: { where: { workspaceId: workspaceOf(userId) }, include: { copies: { where: { userId } } } },
        series: true,
      },
    },
    shelves: { include: { shelf: true } },
  } satisfies Prisma.UserWorkInclude;
}

type UserWorkWithRelations = Prisma.UserWorkGetPayload<{ include: ReturnType<typeof userWorkInclude> }>;

function toWorkDto(
  userWork: UserWorkWithRelations,
  journeyId: string | null,
  seriesWorks: SeriesSiblingDto[] = [],
  rating: number | null = null,
): WorkSummaryDto {
  const own = detailsOf(userWork.details);
  return {
    id: userWork.work.id,
    title: own.title ?? userWork.work.title,
    authors: own.authors ?? userWork.work.authors.map((wa) => wa.author.name),
    status: userWork.status,
    finishedAt: userWork.finishedAt,
    earlierFinishes: userWork.earlierFinishes,
    editions: userWork.work.editions.map((edition) => ({
      id: edition.id,
      format: edition.format,
      publisher: edition.publisher,
      copyId: edition.copies[0]?.id ?? null,
    })),
    journeyId,
    genres: userWork.work.genres,
    seriesName: own.seriesName ?? userWork.work.series?.name ?? null,
    seriesPosition: own.seriesPosition ?? null,
    volumeSet: own.volumeSet ?? false,
    shelfIds: userWork.shelves.map((sw) => sw.shelf.id),
    coverImageUrl: userWork.coverImageUrl ?? userWork.work.coverImageUrl,
    spineImageUrl: userWork.spineImageUrl ?? userWork.work.spineImageUrl,
    backImageUrl: userWork.backImageUrl,
    ownPhotos: (['cover', 'spine', 'back'] as const).filter((slot) => userWork[`${slot}ImageUrl`]),
    description: own.description ?? userWork.work.description,
    originalLanguage: userWork.work.originalLanguage,
    language: userWork.work.language,
    partsCount: userWork.work.partsCount,
    chaptersCount: userWork.work.chaptersCount,
    firstPublishYear: own.firstPublishYear ?? userWork.work.firstPublishYear,
    pageCount: own.pageCount ?? userWork.work.pageCount,
    publisher: own.publisher ?? userWork.work.publisher,
    seriesWorks,
    addedAt: userWork.addedAt,
    rating,
  };
}

// "Other books from that collection" (the actual ask behind wanting
// series parts to show each other) — every other Work sharing this
// seriesId, regardless of whose library they're in, with inLibrary
// telling the frontend whether to link to it or offer to add it.
async function getSeriesSiblings(seriesId: string, currentWorkId: string, userId: string): Promise<SeriesSiblingDto[]> {
  const siblings = await prisma.work.findMany({
    // Catalogue books and the reader's own; never a book another reader typed in by hand.
    where: { seriesId, id: { not: currentWorkId }, OR: [{ externalSource: { not: null } }, { users: { some: { userId } } }] },
    select: { id: true, title: true, coverImageUrl: true },
    // Reading order: by first publication, books with no year after, then by title.
    orderBy: [{ firstPublishYear: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }],
  });
  if (siblings.length === 0) return [];

  const memberships = await prisma.userWork.findMany({
    where: { userId, workId: { in: siblings.map((s) => s.id) } },
    select: { workId: true, coverImageUrl: true },
  });
  const inLibraryIds = new Set(memberships.map((m) => m.workId));
  const ownCovers = new Map(memberships.map((m) => [m.workId, m.coverImageUrl]));

  return siblings.map((sibling) => ({
    workId: sibling.id,
    title: sibling.title,
    coverImageUrl: ownCovers.get(sibling.id) ?? sibling.coverImageUrl,
    inLibrary: inLibraryIds.has(sibling.id),
  }));
}

// No unique constraint on Author.name / Series.name in DATA_MODEL.md, so
// this is a find-first-else-create rather than an atomic upsert — a
// benign MVP simplification; a rare concurrent add of a brand-new name
// could in theory create a duplicate row, acceptable at MVP scale.
async function findOrCreateAuthor(name: string) {
  const existing = await prisma.author.findFirst({ where: { name } });
  return existing ?? prisma.author.create({ data: { name } });
}

async function findOrCreateSeries(name: string) {
  const existing = await prisma.series.findFirst({ where: { name } });
  return existing ?? prisma.series.create({ data: { name } });
}

async function syncRelatedSeriesWorks(
  work: { id: string; title: string; seriesId: string | null; genres: string[] },
  authorNames: string[],
): Promise<string | null> {
  try {
    const discovery = await discoverRelatedBooks(work.title, authorNames[0]);
    if (!discovery || discovery.books.length === 0) return work.seriesId;
    // A "series" named after the book itself (Wikidata often files a famous novel as its own
    // franchise: "Dune" in "Dune") isn't a series to the reader; it only repeats the title.
    if (coverKey(discovery.seriesName) === coverKey(work.title)) return work.seriesId;

    let seriesId = work.seriesId;
    if (!seriesId) {
      const series = await findOrCreateSeries(discovery.seriesName);
      seriesId = series.id;
      await prisma.work.update({
        where: { id: work.id },
        data: { seriesId: series.id },
      });
    }

    for (const sibling of discovery.books) {
      const existing = await prisma.work.findFirst({
        where: {
          OR: [
            { seriesId, title: { equals: sibling.title, mode: 'insensitive' } },
            ...(sibling.externalId
              ? [{ externalSource: sibling.externalSource, externalId: sibling.externalId }]
              : []),
          ],
        },
      });

      if (!existing) {
        const createdSibling = await prisma.work.create({
          data: {
            title: sibling.title,
            seriesId,
            genres: work.genres,
            description: sibling.description,
            coverImageUrl: sibling.coverImageUrl,
            externalSource: sibling.externalSource,
            externalId: sibling.externalId,
            firstPublishYear: sibling.firstPublishYear ?? null,
          },
        });

        if (sibling.authors.length > 0) {
          const authors = await Promise.all(sibling.authors.map(findOrCreateAuthor));
          await prisma.workAuthor.createMany({
            data: authors.map((a) => ({ workId: createdSibling.id, authorId: a.id })),
            skipDuplicates: true,
          });
        }
      }
    }

    return seriesId;
  } catch (err) {
    logger.warn({ err, workId: work.id }, 'Failed to sync related series works');
    return work.seriesId;
  }
}

// Always includes series siblings — every caller of this helper is
// working with exactly one Work, so the extra query is cheap; list
// endpoints (listWorks) build their own DTOs directly with toWorkDto
// instead of going through this, precisely to skip it at N-row scale.
async function getUserWorkOrThrow(userId: string, workId: string): Promise<WorkSummaryDto> {
  const [userWork, journey, review] = await Promise.all([
    prisma.userWork.findUnique({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
      include: userWorkInclude(userId),
    }),
    prisma.readingJourney.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } }, select: { id: true } }),
    prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } }, select: { rating: true } }),
  ]);
  if (!userWork) {
    throw new AppError('NOT_FOUND', 'Work not found in your library');
  }

  const seriesWorks = userWork.work.seriesId
    ? await getSeriesSiblings(userWork.work.seriesId, userWork.work.id, userId)
    : [];

  // Books added before series discovery existed get their siblings found lazily -- in the
  // background (a third-party lookup taking seconds), so opening a book never waits on it;
  // the siblings appear on the next visit.
  const authorNames = userWork.work.authors.map((wa) => wa.author.name);
  if (seriesWorks.length === 0) {
    const work = { id: userWork.work.id, title: userWork.work.title, seriesId: userWork.work.seriesId, genres: userWork.work.genres };
    void syncRelatedSeriesWorks(work, authorNames).catch((err) => logger.warn({ err, workId: work.id }, 'Related-series discovery failed'));
  }
  // Same for a missing cover, and only one that's clearly this book (pickMatchingCover).
  if (!userWork.work.coverImageUrl) fillCoverInBackground(userWork.work.id, userWork.work.title, authorNames);
  // A book page with no synopsis gets one from the catalogues for next time (R15-15).
  const w = userWork.work;
  // A recent year may be a reprint's (a film tie-in edition of a 1965 novel), so it is checked once too.
  if (!w.description || !w.pageCount || !w.firstPublishYear || w.firstPublishYear >= 2000 || w.genres.length === 0) {
    fillDetailsInBackground(w.id, w.title, authorNames);
  }
  // A spine image only ever comes from an upload or generation (T-109) --
  // never from metadata -- so the guard is simply "still missing."
  if (!userWork.work.spineImageUrl) {
    fillSpineArtInBackground(userWork.work.id, userWork.work.title, authorNames, userWork.work.language ?? userWork.work.originalLanguage);
  }

  return toWorkDto(userWork, journey?.id ?? null, seriesWorks, review?.rating ?? null);
}

/** Lowercase letters/digits of any script, subtitle and leading article removed. */
function coverKey(title: string): string {
  return (title.split(/\s*[:;—–(\[]/)[0] ?? title)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

/**
 * The cover for a book added without one -- only from a search result that is clearly the same
 * book: the same main title and, when an author is known, a shared author surname. Otherwise no
 * cover at all (the shelf shows its cloth-cover fallback) rather than some other book's art.
 */
// "Dune" and "Dune: The Notebooks of Frank Herbert's Dune" share a main title; the book itself is the one named exactly.
const fullKey = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
/**
 * A book held with no author matches every book of that title ("Dune": the novel, a graphic novel, a study guide).
 * Search lists the book most readers mean first, so only entries sharing its author are taken as this book.
 */
export function sameBookAsFirst<T extends { authors: string[] }>(authors: string[], same: T[]): T[] {
  const lead = same[0];
  if (authors.length > 0 || !lead || lead.authors.length === 0) return same;
  const surname = (a: string) => coverKey(a).split(' ').pop();
  const wanted = new Set(lead.authors.map(surname).filter((s): s is string => Boolean(s && s.length >= 2)));
  if (wanted.size === 0) return same;
  return same.filter((c) => c.authors.some((a) => wanted.has(surname(a) ?? '')));
}

export function preferExactTitle<T extends { title: string }>(title: string, same: T[]): T[] {
  const exact = same.filter((c) => fullKey(c.title) === fullKey(title));
  return exact.length > 0 ? exact : same;
}

export function pickMatchingCover(title: string, authors: string[], candidates: { title: string; authors: string[]; coverImageUrl: string | null }[]): string | null {
  const want = coverKey(title);
  if (!want) return null;
  const surnames = authors.map((a) => coverKey(a).split(' ').pop()).filter((s): s is string => Boolean(s && s.length >= 2));
  const same = candidates.filter(
    (c) =>
      c.coverImageUrl &&
      coverKey(c.title) === want &&
      (surnames.length === 0 || c.authors.some((a) => surnames.some((s) => coverKey(a).split(' ').includes(s)))),
  );
  return preferExactTitle(title, sameBookAsFirst(authors, same))[0]?.coverImageUrl ?? null;
}

// A book is looked up for a synopsis at most once in a while, not on every visit to its page.
const detailsTriedAt = new Map<string, number>();
const DETAILS_RETRY_MS = 6 * 60 * 60 * 1000;

/** Whether a catalogue entry is this book: the same main title and, when an author is known, a shared surname. */
function isSameBook(title: string, authors: string[], c: { title: string; authors: string[] }): boolean {
  const surnames = authors.map((a) => coverKey(a).split(' ').pop()).filter((s): s is string => Boolean(s && s.length >= 2));
  return coverKey(c.title) === coverKey(title) && (surnames.length === 0 || c.authors.some((a) => surnames.some((s) => coverKey(a).split(' ').includes(s))));
}

/**
 * A synopsis for a book that has none, from a catalogue entry that is clearly the same book. Open
 * Library's "description" in a search result is the book's own first sentence, so only the other
 * providers' descriptions count. Best-effort and never overwrites one that arrived meanwhile.
 */
function fillDetailsInBackground(workId: string, title: string, authors: string[]): void {
  const last = detailsTriedAt.get(workId);
  if (last && Date.now() - last < DETAILS_RETRY_MS) return;
  detailsTriedAt.set(workId, Date.now());
  void (async () => {
    // The title alone first: that list puts the edition most readers mean at the top, where a search with the author's
    // name added brings up odd entries ("Dune Frank Herbert" led with a 72-page Perigee Trade record).
    const sameBook = async (query: string) => preferExactTitle(title, sameBookAsFirst(authors, (await searchBookMetadata(query)).filter((c) => isSameBook(title, authors, c))));
    let same = await sameBook(title);
    if (same.length === 0 && authors[0]) same = await sameBook(`${title} ${authors[0]}`);
    if (same.length === 0) return;
    const first = <T>(pick: (c: (typeof same)[number]) => T | null | undefined): T | undefined => {
      for (const c of same) {
        const value = pick(c);
        if (value !== null && value !== undefined) return value;
      }
      return undefined;
    };
    // Each fact only where still missing, so a reader's own entry (or an earlier fill) is never overwritten.
    // From another catalogue's blurb, or else Open Library's own description of the work (its search only gives a first sentence).
    let description = same.map((c) => (c.externalSource === 'open-library' ? null : usableSynopsis(c.description))).find(Boolean) ?? undefined;
    if (!description) {
      const ol = same.find((c) => c.externalSource === 'open-library' && c.externalId);
      if (ol) description = usableSynopsis(await fetchWorkDescription('open-library', ol.externalId)) ?? undefined;
    }
    // "First published" is the earliest year any entry gives (the others are reprints), and Open Library's page
    // count is a median over editions, so it comes before one edition's own.
    const years = same.map((c) => c.firstPublishYear).filter((y): y is number => typeof y === 'number' && y > 0);
    const firstPublishYear = years.length > 0 ? Math.min(...years) : undefined;
    const pageCount = same.find((c) => c.externalSource === 'open-library' && c.pageCount)?.pageCount ?? first((c) => c.pageCount);
    const publisher = first((c) => c.publisher);
    const genres = [...new Set(same.flatMap((c) => c.genres ?? []))].slice(0, 5);
    if (description) await prisma.work.updateMany({ where: { id: workId, description: null }, data: { description } });
    if (pageCount) await prisma.work.updateMany({ where: { id: workId, pageCount: null }, data: { pageCount } });
    // Empty, or later than the earliest year found (that was a reprint's).
    if (firstPublishYear) {
      await prisma.work.updateMany({ where: { id: workId, OR: [{ firstPublishYear: null }, { firstPublishYear: { gt: firstPublishYear } }] }, data: { firstPublishYear } });
    }
    if (publisher) await prisma.work.updateMany({ where: { id: workId, publisher: null }, data: { publisher } });
    if (genres.length > 0) await prisma.work.updateMany({ where: { id: workId, genres: { isEmpty: true } }, data: { genres } });
  })().catch((err) => logger.warn({ err, workId }, 'Synopsis lookup failed'));
}

function fillCoverInBackground(workId: string, title: string, authors: string[]): void {
  void (async () => {
    const candidates = await searchBookMetadata(authors[0] ? `${title} ${authors[0]}` : title);
    const cover = pickMatchingCover(title, authors, candidates);
    // Only fills a cover that is still missing and still metadata-sourced -- a
    // reader's own upload or generated art (T-109) is never overwritten, even
    // if this lookup, started before either existed, finishes after them.
    if (cover) {
      await prisma.work.updateMany({
        where: { id: workId, coverImageUrl: null, coverImageSource: 'metadata' },
        data: { coverImageUrl: cover },
      });
    }
  })().catch((err) => logger.warn({ err, workId }, 'Cover lookup failed'));
}

/**
 * Generates spine art for a book with no spine/cover image supplied
 * (T-109) -- best-effort, same "never blocks the reader" shape as
 * fillCoverInBackground. A failure (including the live-verified case of
 * NVIDIA's shared image models timing out or being unavailable) simply
 * leaves the deterministic placeholder (frontend's spine-style.ts) in
 * place; nothing here is shown to the reader as an error.
 */
function fillSpineArtInBackground(workId: string, title: string, authors: string[], language: string | null): void {
  void (async () => {
    const result = await generateSpineArt(title, authors, language);
    if (!result) return;

    const storageKey = `${PUBLIC_PREFIX}/generated/${randomUUID()}.jpg`;
    await platform().files.put(storageKey, result.image, 'image/jpeg');

    // Only fills a spine image that is still missing -- an upload or an
    // earlier generation (another request racing this one) wins.
    await prisma.work.updateMany({
      where: { id: workId, spineImageUrl: null },
      data: { spineImageUrl: platform().files.publicUrl(storageKey) },
    });
  })().catch((err) => logger.warn({ err, workId }, 'Spine art generation failed'));
}

export async function createWork(
  userId: string,
  input: CreateWorkInput,
): Promise<{ dto: WorkSummaryDto; alreadyInLibrary: boolean; catalogueAdded: boolean }> {
  if ('workId' in input) {
    const existingWork = await prisma.work.findUnique({ where: { id: input.workId } });
    if (!existingWork) {
      throw new AppError('NOT_FOUND', 'Work not found');
    }
    const existingMembership = await prisma.userWork.findUnique({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: existingWork.id } },
    });
    if (!existingMembership) {
      await prisma.userWork.create({ data: { userId, workId: existingWork.id } });
    }
    await applyStatusAndShelf(userId, existingWork.id, input.status, input.finishedAt, input.shelfId);
    return { dto: await getUserWorkOrThrow(userId, existingWork.id), alreadyInLibrary: Boolean(existingMembership), catalogueAdded: false };
  }

  // An uploaded photo is this reader's alone; a catalogue cover is shared by everyone with the book.
  const ownCover = input.coverImageSource === 'upload' ? (input.coverImageUrl ?? null) : null;
  const ownPhotos = {
    ...(ownCover ? { coverImageUrl: ownCover } : {}),
    ...(input.spineImageUrl ? { spineImageUrl: input.spineImageUrl } : {}),
    ...(input.backImageUrl ? { backImageUrl: input.backImageUrl } : {}),
  };
  const sharedCover = ownCover ? null : (input.coverImageUrl ?? null);

  // True when this book was new to Bunko's own catalogue and has just been added to it (T-177).
  let catalogueAdded = false;
  let work = input.externalSource && input.externalId
    ? await prisma.work.findUnique({
        where: {
          externalSource_externalId: { externalSource: input.externalSource, externalId: input.externalId },
        },
      })
    : null;

  if (work) {
    // If the work already exists in DB, update any missing metadata fields
    // (coverImageUrl, description, originalLanguage, language, partsCount, chaptersCount)
    // with fresh incoming values or fallback search.
    const updateData: Prisma.WorkUpdateInput = {};

    const newCover = sharedCover;
    if (!newCover && !work.coverImageUrl) fillCoverInBackground(work.id, input.title, input.authors);

    if (!work.coverImageUrl && newCover) {
      updateData.coverImageUrl = newCover;
      updateData.coverImageSource = 'metadata';
      work.coverImageUrl = newCover;
    }
    if (!work.spineImageUrl) {
      fillSpineArtInBackground(work.id, input.title, input.authors, input.language ?? input.originalLanguage ?? null);
    }
    if (!work.description && input.description) {
      updateData.description = input.description;
      work.description = input.description;
    }
    if (!work.originalLanguage && input.originalLanguage) {
      updateData.originalLanguage = input.originalLanguage;
      work.originalLanguage = input.originalLanguage;
    }
    if (!work.language && input.language) {
      updateData.language = input.language;
      work.language = input.language;
    }
    if (work.partsCount === null && input.partsCount !== undefined && input.partsCount !== null) {
      updateData.partsCount = input.partsCount;
      work.partsCount = input.partsCount;
    }
    if (work.chaptersCount === null && input.chaptersCount !== undefined && input.chaptersCount !== null) {
      updateData.chaptersCount = input.chaptersCount;
      work.chaptersCount = input.chaptersCount;
    }

    // A book that is this catalogue entry takes this catalogue entry's facts: an earlier fill from another edition's
    // record (72 pages, a graphic novel's genre) is put right the next time the book is added from the entry itself.
    if (input.pageCount && work.pageCount !== input.pageCount) updateData.pageCount = input.pageCount;
    if (input.publisher && work.publisher !== input.publisher) updateData.publisher = input.publisher;
    if (input.firstPublishYear && work.firstPublishYear !== input.firstPublishYear) updateData.firstPublishYear = input.firstPublishYear;
    if (input.genres.length > 0 && input.genres.join('|') !== work.genres.join('|')) updateData.genres = input.genres;

    if (Object.keys(updateData).length > 0) {
      work = await prisma.work.update({
        where: { id: work.id },
        data: updateData,
      });
    }
  } else {
    // A volume set is the reader's own grouping (on UserWork); only a catalogue series is shared.
    const series = input.seriesName && !input.volumeSet ? await findOrCreateSeries(input.seriesName) : null;
    // Best-effort synopsis — if already provided by search candidate (e.g. Google Books,
    // Inventaire, or first sentence), use it directly. Otherwise, attempt a single fetch
    // from the external source once per add.
    // A catalogue's own text is kept only when it reads as a synopsis in the reader's language (not a first
    // sentence, not another language's blurb); one the reader typed for a book of their own is kept as it is.
    const description = !input.externalSource
      ? (input.description ?? null)
      : (usableSynopsis(input.description, input.language) ??
        (input.externalId ? usableSynopsis(await fetchWorkDescription(input.externalSource, input.externalId), input.language) : null));

    work = await prisma.work.create({
      data: {
        title: input.title,
        seriesId: series?.id ?? null,
        genres: input.genres,
        description,
        coverImageUrl: sharedCover,
        coverImageSource: 'metadata',
        originalLanguage: input.originalLanguage ?? null,
        language: input.language ?? null,
        partsCount: input.partsCount ?? null,
        chaptersCount: input.chaptersCount ?? null,
        firstPublishYear: input.firstPublishYear ?? null,
        pageCount: input.pageCount ?? null,
        publisher: input.publisher ?? null,
        externalSource: input.externalSource ?? null,
        externalId: input.externalId ?? null,
      },
    });

    if (input.authors.length > 0) {
      const authors = await Promise.all(input.authors.map(findOrCreateAuthor));
      await prisma.workAuthor.createMany({
        data: authors.map((author) => ({ workId: work!.id, authorId: author.id })),
        skipDuplicates: true,
      });
    }

    // A book the catalogue does not hold yet joins it, so the next reader finds it (the reader is told).
    catalogueAdded = await learnBook({
      title: input.title,
      authors: input.authors,
      language: input.language ?? input.originalLanguage ?? null,
      firstPublishYear: input.firstPublishYear ?? null,
      pageCount: input.pageCount ?? null,
      publisher: input.publisher ?? null,
      genres: input.genres,
      coverImageUrl: sharedCover,
      externalSource: input.externalSource ?? null,
      externalId: input.externalId ?? null,
    });

    // Discover and link related works in the same series or universe, and find a cover when
    // none was given. Both are slow third-party lookups (seconds), so they run after the book
    // is saved instead of holding up the reader's "Add".
    const created = { id: work.id, title: work.title, seriesId: work.seriesId, genres: work.genres };
    void syncRelatedSeriesWorks(created, input.authors).catch((err) =>
      logger.warn({ err, workId: created.id }, 'Related-series discovery failed'),
    );
    if (!sharedCover) fillCoverInBackground(work.id, input.title, input.authors);
    fillSpineArtInBackground(work.id, input.title, input.authors, input.language ?? input.originalLanguage ?? null);
  }

  const existingMembership = await prisma.userWork.findUnique({
    where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: work.id } },
  });
  if (!existingMembership) {
    await prisma.userWork.create({ data: { userId, workId: work.id, ...ownPhotos } });
  } else if (Object.keys(ownPhotos).length > 0) {
    await prisma.userWork.update({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: work.id } }, data: ownPhotos });
  }
  const numbering = {
    ...(input.seriesPosition ? { seriesPosition: input.seriesPosition } : {}),
    ...(input.volumeSet ? { volumeSet: true, ...(input.seriesName ? { seriesName: input.seriesName } : {}) } : {}),
  };
  if (Object.keys(numbering).length > 0) await updateWork(userId, work.id, { details: numbering });
  // "Add" on a book already held must not rewrite its status or dates, or move it off its shelf.
  if (!existingMembership) {
    await applyStatusAndShelf(userId, work.id, input.status, input.finishedAt, input.shelfId);
  } else if (input.shelfId && (await prisma.shelfWork.count({ where: { userWorkId: existingMembership.id } })) === 0) {
    await applyStatusAndShelf(userId, work.id, undefined, undefined, input.shelfId);
  }

  return { dto: await getUserWorkOrThrow(userId, work.id), alreadyInLibrary: Boolean(existingMembership), catalogueAdded };
}

// Sets a non-default status and/or shelves a book right at creation (T-119) — the reader's one
// "Add" submit collapses what used to be a follow-up PATCH /works/:id and a separate
// POST /shelves/:shelfId/works into a single request. Reuses updateWork's own finishedAt
// dating and assignWorkToShelf's own exclusive-membership conflict handling rather than
// duplicating either.
async function applyStatusAndShelf(
  userId: string,
  workId: string,
  status?: UpdateWorkInput['status'],
  finishedAt?: UpdateWorkInput['finishedAt'],
  shelfId?: string,
): Promise<void> {
  if (status) await updateWork(userId, workId, { status, finishedAt });
  if (shelfId) await assignWorkToShelf(userId, shelfId, { workId });
}

/** Books whose title or series, as this reader wrote it, contains each word (Prisma can't search JSON ignoring case). */
async function ownDetailMatches(userId: string, words: string[]): Promise<Map<string, string[]>> {
  const matches = new Map<string, string[]>();
  for (const word of words) {
    const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "UserWork" WHERE "userId" = ${userId}
        AND (("details"->>'title') ILIKE ${like} OR ("details"->>'seriesName') ILIKE ${like})`;
    matches.set(word, rows.map((row) => row.id));
  }
  return matches;
}

export async function listWorks(
  userId: string,
  query: ListWorksQuery,
): Promise<{ items: WorkSummaryDto[]; total: number }> {
  const words = query.q ? query.q.trim().split(/\s+/).slice(0, 8) : [];
  const ownWordMatches = await ownDetailMatches(userId, words);
  const where: Prisma.UserWorkWhereInput = {
    userId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.shelfId ? { shelves: { some: { shelfId: query.shelfId } } } : {}),
    // Every word must appear in the title or an author ("ishiguro klara") (R4-09).
    ...(query.q
      ? {
          AND: words.map((word) => ({
                OR: [
                  { work: { title: { contains: word, mode: 'insensitive' as const } } },
                  { work: { authors: { some: { author: { name: { contains: word, mode: 'insensitive' as const } } } } } },
                  // The reader's own spelling of the title or series.
                  { id: { in: ownWordMatches.get(word) ?? [] } },
                ],
              })),
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.userWork.findMany({
      where,
      include: userWorkInclude(userId),
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      orderBy: { addedAt: 'desc' },
    }),
    prisma.userWork.count({ where }),
  ]);

  const [journeys, reviews] = await Promise.all([
    prisma.readingJourney.findMany({
      where: { userId, workId: { in: rows.map((row) => row.workId) } },
      select: { id: true, workId: true },
    }),
    prisma.review.findMany({
      where: { userId, workId: { in: rows.map((row) => row.workId) } },
      select: { workId: true, rating: true },
    }),
  ]);
  const journeyIdByWorkId = new Map(journeys.map((journey) => [journey.workId, journey.id]));
  const ratingByWorkId = new Map(reviews.map((review) => [review.workId, review.rating]));

  return {
    items: rows.map((row) =>
      toWorkDto(row, journeyIdByWorkId.get(row.workId) ?? null, [], ratingByWorkId.get(row.workId) ?? null),
    ),
    total,
  };
}

export async function getWork(userId: string, workId: string): Promise<WorkSummaryDto> {
  return getUserWorkOrThrow(userId, workId);
}

// Links to buy the physical book; the ISBN comes from any edition of it the reader's library knows.
export async function getBuyLinks(userId: string, workId: string): Promise<{ links: BuyLink[]; affiliate: boolean }> {
  const dto = await getUserWorkOrThrow(userId, workId);
  const edition = await prisma.edition.findFirst({ where: { workId, isbn: { not: null } }, select: { isbn: true } });
  const config = { amazonTag: env.AMAZON_ASSOCIATE_TAG, amazonDomain: env.AMAZON_STORE_DOMAIN, bookshopId: env.BOOKSHOP_AFFILIATE_ID };
  return {
    links: buildBuyLinks({ title: dto.title, authors: dto.authors, isbn: edition?.isbn ?? null }, config),
    affiliate: Boolean(env.AMAZON_ASSOCIATE_TAG || env.BOOKSHOP_AFFILIATE_ID),
  };
}

export async function updateWork(userId: string, workId: string, input: UpdateWorkInput): Promise<WorkSummaryDto> {
  const existing = await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Work not found in your library');
  }
  const status = input.status ?? existing.status;
  if (input.finishedAt && input.finishedAt.getTime() > Date.now() + 86_400_000) {
    throw new AppError('VALIDATION_ERROR', "A book can't be finished in the future");
  }
  if (input.finishedAt !== undefined && status !== 'FINISHED') {
    throw new AppError('VALIDATION_ERROR', 'Only a finished book has a finish date');
  }
  const statusChanged = input.status !== undefined && input.status !== existing.status;
  if (statusChanged || input.finishedAt !== undefined) {
    // Becoming Finished is dated now unless a date (or null, "don't know") is given; any
    // other status has no finish date.
    const finishedAt =
      status !== 'FINISHED' ? null : input.finishedAt !== undefined ? input.finishedAt : statusChanged ? new Date() : existing.finishedAt;
    // Starting a finished book again keeps the earlier date. Within a day it was a mistake being taken back.
    const rereading =
      (status === 'READING' || status === 'WANT_TO_READ') && existing.finishedAt && Date.now() - existing.finishedAt.getTime() > 86_400_000;
    await prisma.userWork.update({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
      data: { status, finishedAt, ...(rereading ? { earlierFinishes: { push: existing.finishedAt! } } : {}) },
    });
  }
  if (input.removeEarlierFinish) {
    const gone = input.removeEarlierFinish.getTime();
    const current = await prisma.userWork.findUniqueOrThrow({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } });
    await prisma.userWork.update({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
      data: { earlierFinishes: current.earlierFinishes.filter((date) => date.getTime() !== gone) },
    });
  }
  // A reader's photos are their own (UserWork), never written to the shared Work row. Null removes
  // the photo, which shows the shared art again.
  const { coverImageUrl, spineImageUrl, backImageUrl } = input;
  if (coverImageUrl !== undefined || spineImageUrl !== undefined || backImageUrl !== undefined) {
    await prisma.userWork.update({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
      data: { coverImageUrl, spineImageUrl, backImageUrl },
    });
  }
  if (input.details) {
    await prisma.userWork.update({
      where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
      data: { details: patchDetails(existing.details, input.details) as Prisma.InputJsonObject },
    });
  }
  return getUserWorkOrThrow(userId, workId);
}

/**
 * Opening or logging a session for a book still marked Want to Read means it's being read
 * (SRS §6.2, automatic where possible). Finished and Did Not Finish stay: that's a reread.
 */
export async function markReadingIfWanted(userId: string, workId: string): Promise<void> {
  await prisma.userWork.updateMany({ where: { userId, workId, status: 'WANT_TO_READ' }, data: { status: 'READING' } });
}

export async function deleteWork(userId: string, workId: string): Promise<void> {
  const existing = await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Work not found in your library');
  }
  // Removing a work from the library removes shelf assignments and the
  // membership row only. It never touches ReadingJourney/ReadingSession —
  // reading history is personal data preserved independently of library
  // membership (SRS §6.4, §24.4).
  await prisma.shelfWork.deleteMany({ where: { userWorkId: existing.id } });
  // A book soundtrack is library configuration, not reading history.
  await prisma.soundtrackMapping.deleteMany({ where: { userId, targetType: 'WORK', targetKey: workId } });
  await prisma.userWork.delete({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } });
}
