import { z } from 'zod';
import { prisma } from '../config/prisma';
import { createEdition, createCopy } from '../modules/editions/editions.service';
import { createWork, deleteWork, updateWork } from '../modules/library/library.service';
import { createNote, deleteNote } from '../modules/notes/notes.service';
import { upsertCanonicalPosition } from '../modules/continuity/canonical-position';
import { searchBookMetadata } from '../modules/metadata/metadata.service';
import { deleteSession, logSession } from '../modules/reading-sessions/reading-sessions.service';
import { deleteReview, upsertReview } from '../modules/reviews/reviews.service';
import { assignWorkToShelf, createShelf, deleteShelf, listShelves, removeWorkFromShelf } from '../modules/shelves/shelves.service';
import { scope } from '../platform/scope';
import { describePosition, libraryBooks, positions, requireBook, sameTitle, type Book } from './books';
import type { AuthInfo, ReadTool, Tool, WriteTool } from './contract';
import { problem, toProblem } from './errors';
import { ensureProfile } from './profile';

/** Runs a tool's work in the caller's workspace, with Bunko's errors reported the way Hina expects. */
export async function asCaller<T>(auth: AuthInfo, work: () => Promise<T>): Promise<T> {
  const { userId, workspaceId, displayName } = auth;
  return scope.run({ userId, workspaceId, displayName }, async () => {
    try {
      return await work();
    } catch (err) {
      throw toProblem(err);
    }
  });
}

/** Hina's clock, handed over by createModule. */
let clock = () => new Date();
export const useClock = (next: () => Date) => {
  clock = next;
};

/** An undo puts back what was there before its step, so it is refused once something newer would be lost. */
const changedSince = (detail: string) => problem(409, 'changed_since', detail);

function read<S extends z.ZodTypeAny>(schema: S, run: (userId: string, input: z.infer<S>) => Promise<{ data: unknown; untrusted?: string[] }>): ReadTool {
  return {
    effect: 'read',
    run: ({ auth, input }) => asCaller(auth, () => run(auth.userId, schema.parse(input))),
  };
}

interface Change<P, U> {
  propose(userId: string, input: unknown): Promise<{ description: string; prepared: P }>;
  confirm(userId: string, prepared: P): Promise<{ result: unknown; undo?: U }>;
  undo?(userId: string, undo: U): Promise<void>;
}

function write<P, U>(change: Change<P, U>): WriteTool {
  return {
    effect: 'write',
    propose: ({ auth, input }) => asCaller(auth, () => change.propose(auth.userId, input)),
    confirm: ({ auth, prepared }) =>
      asCaller(auth, async () => {
        await ensureProfile(auth.userId, auth.workspaceId);
        const { result, undo } = await change.confirm(auth.userId, prepared as P);
        return { result, ...(undo !== undefined ? { undoToken: JSON.stringify(undo) } : {}) };
      }),
    ...(change.undo
      ? { undo: ({ auth, undoToken }) => asCaller(auth, () => change.undo!(auth.userId, JSON.parse(undoToken) as U)) }
      : {}),
  };
}

const title = z.string().trim().min(1).max(300);
const STATUSES = { want_to_read: 'WANT_TO_READ', reading: 'READING', finished: 'FINISHED', did_not_finish: 'DID_NOT_FINISH' } as const;
const status = z.enum(['want_to_read', 'reading', 'finished', 'did_not_finish']);
const statusName = (value: string) => value.toLowerCase().replace(/_/g, ' ');

/** The stored cover as an optional field: absent unless it is an https address (the reader's own photos are not). */
const coverField = (url: string | null | undefined): { cover?: string } => (url?.startsWith('https://') ? { cover: url } : {});

const brief = (book: Book, at: Map<string, string>, shelves: Map<string, string>) => ({
  title: book.title,
  authors: book.authors,
  status: statusName(book.status),
  position: at.get(book.id) ?? null,
  rating: book.rating,
  shelf: book.shelfIds.map((id) => shelves.get(id)).find(Boolean) ?? null,
  series: book.seriesName,
  ...(book.pageCount ? { pages: book.pageCount } : {}),
  ...coverField(book.coverImageUrl),
});

const search = read(
  z.object({ query: z.string().trim().max(200).optional(), status: status.optional(), limit: z.number().int().min(1).max(100).optional() }),
  async (userId, input) => {
    let books = await libraryBooks(userId, input.query || undefined);
    if (input.status) books = books.filter((book) => book.status === STATUSES[input.status!]);
    const total = books.length;
    books = books.slice(0, input.limit ?? 25);
    const at = await positions(userId, books.map((book) => book.id));
    const shelves = new Map((await listShelves(userId)).map((shelf) => [shelf.id, shelf.name]));
    return {
      data: { books: books.map((book) => brief(book, at, shelves)), total },
      untrusted: ['books.title', 'books.authors', 'books.series', 'books.shelf', 'books.cover'],
    };
  },
);

interface Event {
  at: string;
  what: 'read' | 'added' | 'finished' | 'noted' | 'rated';
  title: string;
  detail: string | null;
  cover?: string;
}

export async function recentEvents(userId: string, days: number, limit: number): Promise<Event[]> {
  const since = new Date(clock().getTime() - days * 86_400_000);
  const books = await libraryBooks(userId);
  const known = new Map(books.map(({ id, title, coverImageUrl }) => [id, { title, coverImageUrl }]));
  const [sessions, notes, reviews] = await Promise.all([
    prisma.readingSession.findMany({
      where: { userId, startTime: { gte: since } },
      include: { journey: true },
      orderBy: { startTime: 'desc' },
      take: limit,
    }),
    prisma.note.findMany({ where: { userId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: limit }),
    prisma.review.findMany({ where: { userId, updatedAt: { gte: since }, rating: { not: null } }, orderBy: { updatedAt: 'desc' }, take: limit }),
  ]);
  // A book taken off the shelves keeps its history.
  const missing = [...sessions.map((s) => s.journey.workId), ...notes.map((n) => n.workId), ...reviews.map((r) => r.workId)].filter(
    (id) => !known.has(id),
  );
  if (missing.length > 0) {
    for (const work of await prisma.work.findMany({ where: { id: { in: missing } } })) known.set(work.id, work);
  }
  const event = (at: Date, what: Event['what'], workId: string, detail: string | null): Event => ({
    at: at.toISOString(),
    what,
    title: known.get(workId)?.title ?? 'A book',
    detail,
    ...coverField(known.get(workId)?.coverImageUrl),
  });
  const events = [
    ...sessions.map((s) => {
      const where = s.endPosition && (s.medium === 'PHYSICAL' || s.medium === 'PDF') ? describePosition(s.endPosition) : null;
      const minutes = s.durationSeconds ? `${Math.round(s.durationSeconds / 60)} min` : null;
      return event(s.endTime ?? s.startTime, 'read', s.journey.workId, [where, minutes].filter(Boolean).join(', ') || null);
    }),
    ...books.filter((book) => book.addedAt >= since).map((book) => event(book.addedAt, 'added', book.id, statusName(book.status))),
    ...books.filter((book) => book.finishedAt && book.finishedAt >= since).map((book) => event(book.finishedAt!, 'finished', book.id, null)),
    ...notes.map((note) => event(note.createdAt, 'noted', note.workId, note.body.slice(0, 200))),
    ...reviews.map((review) => event(review.updatedAt, 'rated', review.workId, `${review.rating} of 5`)),
  ];
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

const activity = read(
  z.object({ days: z.number().int().min(1).max(3650).optional(), limit: z.number().int().min(1).max(50).optional() }),
  async (userId, input) => ({
    data: { events: await recentEvents(userId, input.days ?? 30, input.limit ?? 15) },
    untrusted: ['events.title', 'events.detail', 'events.cover'],
  }),
);

export async function suggestions(userId: string, limit: number): Promise<{ title: string; authors: string[]; reason: string; cover?: string }[]> {
  const books = await libraryBooks(userId);
  const at = await positions(userId, books.map((book) => book.id));
  const lastRead = new Map<string, number>();
  for (const session of await prisma.readingSession.findMany({ where: { userId }, include: { journey: true }, orderBy: { startTime: 'asc' } })) {
    lastRead.set(session.journey.workId, session.startTime.getTime());
  }
  const going = books
    .filter((book) => book.status === 'READING')
    .sort((a, b) => (lastRead.get(b.id) ?? 0) - (lastRead.get(a.id) ?? 0))
    .map((book) => ({ book, reason: at.has(book.id) ? `You're reading it, at ${at.get(book.id)}.` : "You're reading it." }));
  const waiting = books.filter((book) => book.status === 'WANT_TO_READ').sort((a, b) => a.addedAt.getTime() - b.addedAt.getTime());
  const finished = books.filter((book) => book.status === 'FINISHED');
  const before = (book: Book) =>
    finished.find(
      (other) => other.seriesName && other.seriesName === book.seriesName && book.seriesPosition && other.seriesPosition === book.seriesPosition - 1,
    );
  const next = waiting.filter(before).map((book) => ({ book, reason: `Next after ${before(book)!.title} in ${book.seriesName}.` }));
  const rest = waiting.filter((book) => !before(book)).map((book) => ({ book, reason: 'Waiting on your want-to-read list the longest.' }));
  if (rest.length > 1) rest.slice(1).forEach((entry) => (entry.reason = 'On your want-to-read list.'));
  return [...going, ...next, ...rest].slice(0, limit).map(({ book, reason }) => ({
    title: book.title,
    authors: book.authors,
    reason,
    ...coverField(book.coverImageUrl),
  }));
}

const suggest = read(z.object({ limit: z.number().int().min(1).max(10).optional() }), async (userId, input) => ({
  data: { suggestions: await suggestions(userId, input.limit ?? 3) },
  untrusted: ['suggestions.title', 'suggestions.authors', 'suggestions.reason', 'suggestions.cover'],
}));

/** A finish date belongs only to a finished book, so it is only sent back with that status. */
const restoreStatus = (userId: string, workId: string, was: string, finishedAt: string | null) =>
  updateWork(userId, workId, {
    status: was as 'READING',
    ...(was === 'FINISHED' ? { finishedAt: finishedAt ? new Date(finishedAt) : null } : {}),
  });

// ---- add_to_shelf ----

interface AddPlan {
  workId: string | null;
  newWork: { title: string; authors: string[] } & Record<string, unknown>;
  status?: keyof typeof STATUSES;
  shelf?: string;
}

interface AddUndo {
  workId: string;
  created: boolean;
  createdShelfId: string | null;
  /** What the step left behind, to tell whether it has changed since. */
  set: { status: string | null; shelfId: string | null; at: string };
  previous: { status: string; finishedAt: string | null; shelfId: string | null } | null;
}

const addInput = z.object({ title, author: z.string().trim().min(1).max(200).optional(), status: status.optional(), shelf: z.string().trim().min(1).max(100).optional() });

const add = write<AddPlan, AddUndo>({
  async propose(userId, raw) {
    const input = addInput.parse(raw);
    const owned = await libraryBooks(userId, input.title);
    const existing = owned.find(
      (book) => sameTitle(book.title, input.title) && (!input.author || book.authors.some((a) => a.toLowerCase().includes(input.author!.toLowerCase()))),
    );
    if (existing) {
      const changes = [input.shelf ? `put it on your "${input.shelf}" shelf` : null, input.status ? `mark it ${statusName(input.status)}` : null];
      return {
        description: input.status || input.shelf
          ? `"${existing.title}" is already in your library: ${changes.filter(Boolean).join(' and ')}.`
          : `"${existing.title}" is already in your library. Nothing will change.`,
        prepared: { workId: existing.id, newWork: { title: existing.title, authors: existing.authors }, status: input.status, shelf: input.shelf },
      };
    }
    // The catalogues give a cover, author and page count; only a book whose title really is the one asked for.
    const hit = (await searchBookMetadata(input.author ? `${input.title} ${input.author}` : input.title).catch(() => [])).find(
      (candidate) => sameTitle(candidate.title, input.title),
    );
    const newWork = hit
      ? {
          title: hit.title,
          authors: hit.authors,
          coverImageUrl: hit.coverImageUrl ?? null,
          externalSource: hit.externalSource,
          externalId: hit.externalId,
          description: hit.description ?? null,
          language: hit.language ?? null,
          firstPublishYear: hit.firstPublishYear ?? null,
          pageCount: hit.pageCount ?? null,
          publisher: hit.publisher ?? null,
        }
      : { title: input.title, authors: input.author ? [input.author] : [] };
    const by = newWork.authors[0] ? ` by ${newWork.authors[0]}` : '';
    const where = input.shelf ? ` on your "${input.shelf}" shelf` : '';
    return {
      description: `Add "${newWork.title}"${by} to your library${where} (${statusName(input.status ?? 'want_to_read')}).`,
      prepared: { workId: null, newWork, status: input.status, shelf: input.shelf },
    };
  },
  async confirm(userId, plan) {
    const before = plan.workId ? (await libraryBooks(userId)).find((book) => book.id === plan.workId) : undefined;
    const wanted = plan.status ? STATUSES[plan.status] : undefined;
    let shelfId: string | undefined;
    let createdShelfId: string | null = null;
    if (plan.shelf) {
      shelfId = (await listShelves(userId)).find((shelf) => shelf.name.toLowerCase() === plan.shelf!.toLowerCase())?.id;
      if (!shelfId) shelfId = createdShelfId = (await createShelf(userId, { name: plan.shelf })).id;
    }

    let workId: string;
    let created: boolean;
    if (before) {
      workId = before.id;
      created = false;
      if (wanted) await updateWork(userId, workId, { status: wanted });
      if (shelfId) await assignWorkToShelf(userId, shelfId, { workId, confirmMove: true });
    } else {
      const input = plan.workId
        ? { workId: plan.workId, status: wanted, shelfId }
        : { genres: [], ...plan.newWork, status: wanted ?? ('WANT_TO_READ' as const), shelfId };
      const added = await createWork(userId, input as Parameters<typeof createWork>[1]);
      workId = added.dto.id;
      created = !added.alreadyInLibrary;
    }
    // A book found to be held already is left as it was, so there is nothing of this step to put back.
    const untouched = !before && !created;
    return {
      result: { title: plan.newWork.title, added: created },
      undo: {
        workId,
        created,
        createdShelfId,
        set: {
          status: untouched ? null : created ? (wanted ?? 'WANT_TO_READ') : (wanted ?? null),
          shelfId: untouched ? null : (shelfId ?? null),
          at: new Date().toISOString(),
        },
        previous: before ? { status: before.status, finishedAt: before.finishedAt?.toISOString() ?? null, shelfId: before.shelfIds[0] ?? null } : null,
      },
    };
  },
  async undo(userId, undo) {
    const book = (await libraryBooks(userId)).find((b) => b.id === undo.workId);
    if (book) {
      const moved = undo.set?.shelfId && (book.shelfIds[0] ?? null) !== undo.set.shelfId;
      const restatused = undo.set?.status && book.status !== undo.set.status;
      if (!undo.set || moved || restatused || (await usedSince(userId, undo))) {
        throw changedSince(`"${book.title}" has been changed or read since it was added, so this can't be undone.`);
      }
      if (undo.created) await deleteWork(userId, undo.workId);
      else if (undo.previous) {
        // Only what the step itself changed is put back.
        if (undo.set.status) await restoreStatus(userId, undo.workId, undo.previous.status, undo.previous.finishedAt);
        if (undo.set.shelfId) {
          if (undo.previous.shelfId) await assignWorkToShelf(userId, undo.previous.shelfId, { workId: undo.workId, confirmMove: true });
          else await removeWorkFromShelf(userId, undo.set.shelfId, undo.workId);
        }
      }
    }
    // A shelf made by this step stays once other books are on it.
    const shelfId = undo.createdShelfId;
    if (shelfId && (await listShelves(userId)).some((shelf) => shelf.id === shelfId)) {
      if ((await prisma.shelfWork.count({ where: { shelfId } })) === 0) await deleteShelf(userId, shelfId);
    }
  },
});

/** Whether the reader has done anything with the book that undoing an add would take off their shelves. */
async function usedSince(userId: string, undo: AddUndo): Promise<boolean> {
  const { workId } = undo;
  const membership = await prisma.userWork.findFirst({ where: { userId, workId } });
  if (!membership) return false;
  // A book they already had only loses something when its status is put back over later reading.
  if (!undo.created) {
    if (!undo.set.status) return false;
    return (await prisma.readingSession.count({ where: { userId, journey: { workId }, createdAt: { gt: new Date(undo.set.at) } } })) > 0;
  }
  const since = membership.addedAt;
  const [sessions, notes, reviews] = await Promise.all([
    prisma.readingSession.count({ where: { userId, journey: { workId }, createdAt: { gte: since } } }),
    prisma.note.count({ where: { userId, workId, updatedAt: { gte: since } } }),
    prisma.review.count({ where: { userId, workId, updatedAt: { gte: since } } }),
  ]);
  const { details, coverImageUrl, spineImageUrl, backImageUrl } = membership;
  return sessions + notes + reviews > 0 || Boolean(details || coverImageUrl || spineImageUrl || backImageUrl);
}

// ---- set_progress ----

interface ProgressPlan {
  workId: string;
  title: string;
  position: string | null;
  finished: boolean;
}

interface ProgressUndo {
  workId: string;
  /** What the step left behind, to tell whether it has changed since. */
  set: { status: string; position: string | null };
  status: string;
  finishedAt: string | null;
  sessionId: string | null;
  createdEditionId: string | null;
  journey: { id: string; position: Record<string, unknown> | null } | null;
}

const progressInput = z
  .object({ title, page: z.number().int().min(1).max(100_000).optional(), chapter: z.string().trim().min(1).max(100).optional(), finished: z.boolean().optional() })
  .refine((input) => input.page || input.chapter || input.finished, { message: 'Say the page or chapter you are on, or that you finished it.' });

/** A copy a page number can belong to: the printed one, else a PDF, else a printed one noted for the purpose. */
async function pageCopy(userId: string, book: Book): Promise<{ copyId: string; createdEditionId: string | null }> {
  for (const format of ['PHYSICAL', 'PDF']) {
    const edition = book.editions.find((e) => e.format === format && e.copyId);
    if (edition) return { copyId: edition.copyId!, createdEditionId: null };
  }
  const edition = await createEdition(userId, { workId: book.id, format: 'PHYSICAL' });
  const copy = await createCopy(userId, { editionId: edition.id });
  return { copyId: copy.id, createdEditionId: edition.id };
}

const progress = write<ProgressPlan, ProgressUndo>({
  async propose(userId, raw) {
    const input = progressInput.parse(raw);
    const book = await requireBook(userId, input.title);
    const position = input.page ? String(input.page) : (input.chapter ?? null);
    const parts = [
      position ? `set "${book.title}" to ${describePosition(position)}` : null,
      input.finished ? (position ? 'mark it finished' : `mark "${book.title}" finished`) : null,
    ].filter(Boolean);
    const sentence = parts.join(' and ');
    return {
      description: `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`,
      prepared: { workId: book.id, title: book.title, position, finished: input.finished ?? false },
    };
  },
  async confirm(userId, plan) {
    const book = (await libraryBooks(userId)).find((b) => b.id === plan.workId);
    if (!book) throw problem(404, 'book_not_found', `"${plan.title}" isn't in your library any more.`);
    const journey = await prisma.readingJourney.findUnique({
      where: { workspaceId_userId_workId: { workspaceId: scope.getStore()!.workspaceId, userId, workId: book.id } },
      include: { canonicalPosition: true },
    });
    const undo: ProgressUndo = {
      workId: book.id,
      set: { status: plan.finished ? 'FINISHED' : 'READING', position: plan.position },
      status: book.status,
      finishedAt: book.finishedAt?.toISOString() ?? null,
      sessionId: null,
      createdEditionId: null,
      journey: journey ? { id: journey.id, position: journey.canonicalPosition ? { ...journey.canonicalPosition } : null } : null,
    };
    if (plan.position) {
      const { copyId, createdEditionId } = await pageCopy(userId, book);
      undo.createdEditionId = createdEditionId;
      const at = journey?.canonicalPosition?.chapterLabel;
      const forward = at && /^\d+$/.test(at) && /^\d+$/.test(plan.position) && Number(at) < Number(plan.position);
      const session = await logSession(userId, { copyId, minutes: 0, startPosition: forward ? at : null, endPosition: plan.position }, clock());
      undo.sessionId = session.id;
    }
    if (plan.finished) await updateWork(userId, book.id, { status: 'FINISHED', finishedAt: clock() });
    else if (book.status !== 'READING') await updateWork(userId, book.id, { status: 'READING' });
    return { result: { title: book.title, position: plan.position ? describePosition(plan.position) : null, finished: plan.finished }, undo };
  },
  async undo(userId, undo) {
    await assertUnmoved(userId, undo);
    if (undo.sessionId) await deleteSession(userId, undo.sessionId);
    const journey = await prisma.readingJourney.findUnique({
      where: { workspaceId_userId_workId: { workspaceId: scope.getStore()!.workspaceId, userId, workId: undo.workId } },
    });
    if (journey) {
      const before = undo.journey?.position;
      if (before) {
        const { structuralId, chapterLabel, textAnchor, pageNumber, confidence } = before as {
          structuralId: string | null;
          chapterLabel: string | null;
          textAnchor: string | null;
          pageNumber: number | null;
          confidence: number | null;
        };
        await upsertCanonicalPosition(journey.id, { structuralId, chapterLabel, textAnchor, pageNumber, confidence });
      } else if (journey.canonicalPositionId) {
        await prisma.readingJourney.update({ where: { id: journey.id }, data: { canonicalPositionId: null } });
        await prisma.readingPosition.delete({ where: { id: journey.canonicalPositionId } });
      }
    }
    if (undo.createdEditionId) {
      await prisma.copy.deleteMany({ where: { userId, editionId: undo.createdEditionId } });
      await prisma.edition.delete({ where: { id: undo.createdEditionId } });
    }
    await restoreStatus(userId, undo.workId, undo.status, undo.finishedAt);
  },
});

async function assertUnmoved(userId: string, undo: ProgressUndo): Promise<void> {
  const book = (await libraryBooks(userId)).find((b) => b.id === undo.workId);
  if (!book) throw changedSince("That book isn't in your library any more, so there is nothing to undo.");
  const now = (await positions(userId, [book.id])).get(book.id);
  const mine = undo.sessionId ? await prisma.readingSession.findFirst({ where: { id: undo.sessionId, userId } }) : null;
  const later = mine
    ? await prisma.readingSession.count({ where: { userId, journeyId: mine.journeyId, id: { not: mine.id }, createdAt: { gt: mine.createdAt } } })
    : 0;
  const movedOn = undo.set?.position && now !== describePosition(undo.set.position);
  if (!undo.set || movedOn || later > 0 || book.status !== undo.set.status) {
    const where = now ? ` (now ${now})` : '';
    throw changedSince(`"${book.title}" has moved on since that step${where}, so it can't be undone. Set the page you want instead.`);
  }
}

// ---- add_note, set_rating, remove_book ----

const noteInput = z.object({ title, note: z.string().trim().min(1).max(10_000) });

const note = write<{ workId: string; title: string; body: string }, { noteId: string; updatedAt: string }>({
  async propose(userId, raw) {
    const input = noteInput.parse(raw);
    const book = await requireBook(userId, input.title);
    const preview = input.note.length > 200 ? `${input.note.slice(0, 200)}…` : input.note;
    return { description: `Add a note to "${book.title}": "${preview}"`, prepared: { workId: book.id, title: book.title, body: input.note } };
  },
  async confirm(userId, plan) {
    const created = await createNote(userId, plan.workId, { scope: 'BOOK', body: plan.body });
    return { result: { title: plan.title }, undo: { noteId: created.id, updatedAt: new Date(created.updatedAt).toISOString() } };
  },
  async undo(userId, undo) {
    const current = await prisma.note.findFirst({ where: { id: undo.noteId, userId } });
    if (current && current.updatedAt.toISOString() !== undo.updatedAt) {
      throw changedSince('That note has been edited since, so it is being kept.');
    }
    await deleteNote(userId, undo.noteId);
  },
});

const ratingInput = z.object({ title, rating: z.number().int().min(1).max(5) });

const rate = write<{ workId: string; title: string; rating: number }, { workId: string; rating: number; previous: { rating: number | null } | null }>({
  async propose(userId, raw) {
    const input = ratingInput.parse(raw);
    const book = await requireBook(userId, input.title);
    const was = book.rating ? ` (it was ${book.rating})` : '';
    return { description: `Rate "${book.title}" ${input.rating} of 5${was}.`, prepared: { workId: book.id, title: book.title, rating: input.rating } };
  },
  async confirm(userId, plan) {
    const before = await prisma.review.findFirst({ where: { userId, workId: plan.workId } });
    // The review is saved whole, so what was already written is passed back in.
    await upsertReview(userId, plan.workId, {
      rating: plan.rating,
      body: before?.body ?? null,
      isFavourite: before?.isFavourite ?? false,
      rereadIntention: before?.rereadIntention ?? false,
      metadata: (before?.metadata as Record<string, unknown> | null) ?? null,
    });
    return { result: { title: plan.title, rating: plan.rating }, undo: { workId: plan.workId, rating: plan.rating, previous: before ? { rating: before.rating } : null } };
  },
  async undo(userId, undo) {
    const current = await prisma.review.findFirst({ where: { userId, workId: undo.workId } });
    // Taking back a first rating removes the whole review, with anything written on it since.
    const written = current && (current.body || current.isFavourite || current.rereadIntention || current.metadata);
    if (!current || current.rating !== undo.rating || (!undo.previous && written)) {
      throw changedSince('The rating or review has been changed since, so this is being kept.');
    }
    if (!undo.previous) return deleteReview(userId, undo.workId);
    await prisma.review.updateMany({ where: { userId, workId: undo.workId }, data: { rating: undo.previous.rating } });
  },
});

const removeInput = z.object({ title });

const remove = write<{ workId: string; title: string }, never>({
  async propose(userId, raw) {
    const book = await requireBook(userId, removeInput.parse(raw).title);
    return {
      description: `Remove "${book.title}" from your library and shelves. Your reading history and notes are kept.`,
      prepared: { workId: book.id, title: book.title },
    };
  },
  async confirm(userId, plan) {
    await deleteWork(userId, plan.workId);
    return { result: { title: plan.title } };
  },
});

export const tools: Record<string, Tool> = {
  'bunko.search_books': search,
  'bunko.recent_activity': activity,
  'bunko.suggest_next': suggest,
  'bunko.add_to_shelf': add,
  'bunko.set_progress': progress,
  'bunko.add_note': note,
  'bunko.set_rating': rate,
  'bunko.remove_book': remove,
};
