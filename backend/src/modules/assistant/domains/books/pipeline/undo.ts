import type { Prisma } from '@prisma/client';
import { shownTitle } from '../../../../library/book-details';
import type { IntentPlan } from '../../../intent/IntentPlan';
import { IntentTargetType } from '../../../intent/IntentTargetType';
import { prisma } from '../../../../../config/prisma';
import { deleteWork, updateWork } from '../../../../library/library.service';
import { deleteReview, upsertReview } from '../../../../reviews/reviews.service';
import { deleteNote } from '../../../../notes/notes.service';
import { assignWorkToShelf, deleteShelf, removeWorkFromShelf } from '../../../../shelves/shelves.service';
import { BookIntent } from '../intent/BookIntent';
import { STATUS_LABEL, type ReadingStatus } from '../data/status';
import { listJoin, mainTitle, norm, rankByTitle, titleScore } from '../text/match';
import { workspaceOf } from '../../../../../platform/scope';

// "undo" (T-104): what the last message's plan was about to change is snapshotted before it
// runs; "undo" puts every one of those books back exactly as it was -- status, rating and
// review, notes, shelves -- removes books that plan added, and deletes shelves it created
// (if still empty). One level: the last change only, for half an hour.

/** "undo just the left hand one, it should stay", "undo only the circe part", "undo that but keep klara on it": undo with a scope. */
export const UNDO_SCOPED = /^\s*(?:(?:actually|ok(?:ay)?|oh|oops|wait|no|hmm+|hm+|sorry|um|ugh)[,!.\s]+)*(?:please\s+)?(?:can you\s+)?(?:undo|revert)\s+(?:just|only|the last thing for|the last bit for|that\s+but\s+keep|that,?\s+but\s+keep)\b/i;

export const UNDO_ASK =
  /^\s*(?:(?:actually|ok(?:ay)?|oh|oops|wait|no|hmm+|hm+|sorry|um|ugh)[,!.\s]+)*(?:please\s+)?(?:can you\s+)?(?:undo|revert|take (?:that|it) back|put it back|never ?mind,? undo)(?:\s+(?:that|it|this|all of that|all that|everything|(?:the |that )?last (?:one|change|thing|bit|part)))?(?:\s+please)?(?:[.!,;-]+\s*(?!(?:add|put|rate|mark|set|remove|delete|note|make|start|finish|move|create|log|review|summari[sz]e|undo)\b)\S[^]*)?[.!]*\s*$/i;

interface BookState {
  workId: string;
  title: string;
  status: ReadingStatus;
  addedAt: Date;
  finishedAt: Date | null;
  earlierFinishes: Date[];
  review: { rating: number | null; body: string | null; isFavourite: boolean; rereadIntention: boolean } | null;
  shelfIds: string[];
  noteIds: string[];
  photos: { coverImageUrl: string | null; spineImageUrl: string | null; backImageUrl: string | null };
  /** The reader's own corrections and volume numbering. */
  details: Prisma.JsonValue;
}

export interface Snapshot {
  at: number;
  books: BookState[];
  libraryIds: string[];
  shelfIds: string[];
}

const TTL_MS = 30 * 60 * 1000;
const last = new Map<string, Snapshot>();

async function bookState(userId: string, workId: string): Promise<BookState | undefined> {
  const uw = await prisma.userWork.findUnique({
    where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
    include: { work: { select: { title: true } }, shelves: { select: { shelfId: true } } },
  });
  if (!uw) return undefined;
  const [review, notes] = await Promise.all([
    prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } }),
    prisma.note.findMany({ where: { userId, workId }, select: { id: true } }),
  ]);
  return {
    workId,
    title: shownTitle(uw.work.title, uw.details),
    details: uw.details,
    status: uw.status as ReadingStatus,
    addedAt: uw.addedAt,
    finishedAt: uw.finishedAt,
    earlierFinishes: uw.earlierFinishes,
    photos: { coverImageUrl: uw.coverImageUrl, spineImageUrl: uw.spineImageUrl, backImageUrl: uw.backImageUrl },
    review: review ? { rating: review.rating, body: review.body, isFavourite: review.isFavourite, rereadIntention: review.rereadIntention } : null,
    shelfIds: uw.shelves.map((s) => s.shelfId),
    noteIds: notes.map((n) => n.id),
  };
}

export async function snapshotBefore(userId: string, plan: IntentPlan): Promise<Snapshot | undefined> {
  const changes = plan.intents.filter((i) => ![BookIntent.LibraryQuestion, BookIntent.SearchLibrary, BookIntent.RecommendBook, 'AskQuestion', 'Help'].includes(i.type as BookIntent));
  if (changes.length === 0) return undefined;
  const library = await prisma.userWork.findMany({ where: { userId }, include: { work: { select: { title: true } } } });
  const owned = library.map((uw) => ({ title: shownTitle(uw.work.title, uw.details), workId: uw.workId }));
  const workIds = new Set<string>();
  for (const i of changes) {
    for (const t of i.targets ?? []) {
      if (t.type !== IntentTargetType.Book) continue;
      const best = rankByTitle(t.name, owned)[0];
      if (best && best.score >= 80) workIds.add(best.item.workId);
    }
  }
  const books = (await Promise.all([...workIds].map((id) => bookState(userId, id)))).filter((b): b is BookState => Boolean(b));
  const shelves = await prisma.shelf.findMany({ where: { userId }, select: { id: true } });
  return { at: Date.now(), books, libraryIds: library.map((uw) => uw.workId), shelfIds: shelves.map((s) => s.id) };
}

export function rememberChange(userId: string, snapshot: Snapshot): void {
  last.set(userId, snapshot);
}

export function forgetChange(userId: string): void {
  last.delete(userId);
}

/** Everything a books plan changes is covered by the snapshot. */
export function hasUntrackedChanges(): boolean {
  return false;
}

export type UndoFacet = 'status' | 'rating' | 'shelf' | 'note';

const FACET_WORDS: Record<string, UndoFacet> = { rating: 'rating', review: 'rating', stars: 'rating', star: 'rating', shelf: 'shelf', shelves: 'shelf', status: 'status', note: 'note', notes: 'note' };

/**
 * Which parts of the last change the reader wants undone, when they say: "i only wanted the shelf part, the
 * rating was a mistake" keeps the shelf and undoes the rest; "undo just the rating" undoes only that. Null is all of it.
 */
export function undoFacets(message: string): Set<UndoFacet> | null {
  const text = message.toLowerCase();
  const keep = /\bonly (?:wanted|meant|needed|want|need)\s+(?:the\s+)?(shelf|shelves|rating|review|stars?|status|notes?)\b/.exec(text);
  if (keep) {
    const kept = FACET_WORDS[keep[1]!];
    return new Set((['status', 'rating', 'shelf', 'note'] as UndoFacet[]).filter((f) => f !== kept));
  }
  const only = /\b(?:undo|revert|take back|remove)\s+(?:just|only)\s+(?:the\s+)?(shelf|shelves|rating|review|stars?|status|notes?)\b/.exec(text) ?? /\bthe\s+(rating|review|shelf|status|note)\s+(?:was|is)\s+(?:a\s+)?(?:mistake|wrong)\b/.exec(text);
  if (only) return new Set([FACET_WORDS[only[1]!]!]);
  return null;
}

/** Titles in the message ("undo only the circe part", "keep klara on it") against the books the last change touched. */
export function scopeOfBooks(message: string, snap: Snapshot): { onlyIds: Set<string> | null; keepIds: Set<string> } {
  const text = message.toLowerCase();
  const keepIds = new Set<string>();
  const onlyIds = new Set<string>();
  const only = /\b(?:undo|revert)\s+(?:just|only|the last (?:thing|bit|change|part) (?:for|on|with))\s+(.+?)(?:\s+(?:part|one|move|bit))?\s*(?:[,.;]|$)/.exec(text)?.[1] ?? '';
  const keep = /\b(?:keep|but keep|leave)\s+(.+?)(?:\s+(?:on it|there|where it is|as it is|alone))?\s*(?:[,.;]|$)/.exec(text)?.[1] ?? '';
  const stay = /\b(?:(.+?)\s+(?:can|should|must)\s+stay)/.exec(text)?.[1] ?? '';
  const match = (fragment: string, title: string) => {
    const frag = norm(fragment).replace(/^(the|my)\s+/, '');
    const t = norm(mainTitle(title)).replace(/^(the|a|an)\s+/, '');
    return frag.length >= 3 && (t.includes(frag) || frag.includes(t) || titleScore(frag, title) >= 70);
  };
  for (const b of snap.books) {
    if (only && match(only, b.title)) onlyIds.add(b.workId);
    if (keep && match(keep, b.title)) keepIds.add(b.workId);
    if (stay && match(stay, b.title)) keepIds.add(b.workId);
  }
  return { onlyIds: onlyIds.size > 0 ? onlyIds : null, keepIds };
}

export async function undoLastChange(userId: string, only?: Set<UndoFacet> | null, message = ''): Promise<string> {
  const wants = (facet: UndoFacet) => !only || only.has(facet);
  const snap = last.get(userId);
  last.delete(userId);
  if (!snap || Date.now() - snap.at > TTL_MS) {
    return "There's nothing for me to undo. I can undo the last change I made, for half an hour after it.";
  }
  const done: string[] = [];
  const scope = message ? scopeOfBooks(message, snap) : { onlyIds: null, keepIds: new Set<string>() };
  // A book-by-book scope leaves the library and shelf list alone, like a facet scope does.
  const scoped = Boolean(only) || scope.onlyIds !== null || scope.keepIds.size > 0;

  for (const before of snap.books) {
    if (scope.keepIds.has(before.workId) || (scope.onlyIds && !scope.onlyIds.has(before.workId))) continue;
    const now = await bookState(userId, before.workId);
    if (!now) {
      // Removed by that change: back into the library, as it was.
      await prisma.userWork.create({
        data: { userId, workId: before.workId, status: before.status, addedAt: before.addedAt, finishedAt: before.finishedAt, earlierFinishes: before.earlierFinishes, ...before.photos, details: before.details ?? undefined },
      });
      for (const shelfId of before.shelfIds) await assignWorkToShelf(userId, shelfId, { workId: before.workId }).catch(() => undefined);
      done.push(`put ${before.title} back in your library`);
      continue;
    }
    if (wants('status') && now.status !== before.status) {
      await updateWork(userId, before.workId, { status: before.status });
      // The original finish date, not "now".
      await prisma.userWork.update({
        where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: before.workId } },
        data: { finishedAt: before.finishedAt, earlierFinishes: before.earlierFinishes },
      });
      done.push(`set ${before.title} back to ${STATUS_LABEL[before.status]}`);
    }
    const r1 = JSON.stringify(before.review);
    const r2 = JSON.stringify(now.review);
    if (wants('rating') && r1 !== r2) {
      if (before.review) await upsertReview(userId, before.workId, before.review);
      else await deleteReview(userId, before.workId);
      // Say "review" only where there was one.
      const had = before.review?.body ? 'rating and review' : 'rating';
      const gone = now.review?.body ? 'rating and review' : 'rating';
      done.push(before.review ? `restored your earlier ${had} of ${before.title}` : `removed the ${gone} from ${before.title}`);
    }
    const newNotes = wants('note') ? now.noteIds.filter((id) => !before.noteIds.includes(id)) : [];
    for (const id of newNotes) await deleteNote(userId, id);
    if (newNotes.length) done.push(`deleted the note${newNotes.length > 1 ? 's' : ''} I added to ${before.title}`);
    const added = wants('shelf') ? now.shelfIds.filter((id) => !before.shelfIds.includes(id)) : [];
    const removed = wants('shelf') ? before.shelfIds.filter((id) => !now.shelfIds.includes(id)) : [];
    for (const id of added) await removeWorkFromShelf(userId, id, before.workId).catch(() => undefined);
    for (const id of removed) await assignWorkToShelf(userId, id, { workId: before.workId }).catch(() => undefined);
    if (added.length || removed.length) done.push(`put ${before.title}'s shelves back as they were`);
  }

  // Books that change added: out again.
  const libraryNow = await prisma.userWork.findMany({ where: { userId }, include: { work: { select: { title: true } } } });
  for (const uw of scoped ? [] : libraryNow.filter((uw) => !snap.libraryIds.includes(uw.workId))) {
    await deleteWork(userId, uw.workId);
    done.push(`took ${uw.work.title} back out of your library`);
  }
  // Shelves it created, if still empty.
  const shelvesNow = await prisma.shelf.findMany({ where: { userId }, include: { works: { select: { shelfId: true } } } });
  for (const shelf of scoped ? [] : shelvesNow.filter((s) => !snap.shelfIds.includes(s.id) && s.works.length === 0)) {
    await deleteShelf(userId, shelf.id);
    done.push(`deleted the "${shelf.name}" shelf`);
  }

  if (done.length === 0) return 'That change is already undone; nothing needed putting back.';
  const sentence = listJoin(done);
  return `Undone: I ${sentence}.`;
}
