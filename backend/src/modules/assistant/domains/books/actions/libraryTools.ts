import { BaseTool } from '../../../sdk/BaseTool';
import type { AIToolContext } from '../../../sdk/AIToolContext';
import type { AIToolResult } from '../../../sdk/AIToolResult';
import { prisma } from '../../../../../config/prisma';
import { createWork, deleteWork, updateWork } from '../../../../library/library.service';
import { searchBookMetadata, type MetadataCandidate } from '../../../../metadata/metadata.service';
import { STATUS_LABEL, isPausedWord, toStatus, type ReadingStatus } from '../data/status';
import { distance } from 'fastest-levenshtein';
import { loadLibrary } from '../data/library';
import { mainTitle, norm, titleScore } from '../text/match';
import { workspaceOf } from '../../../../../platform/scope';

export interface BookResult {
  title: string;
  workId: string;
  status?: ReadingStatus;
}

/** The reader's own copy of the book: its title, or undefined when it isn't in their library. */
export async function ownBook(userId: string, workId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(workId)) return undefined;
  return prisma.userWork.findUnique({
    where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } },
    include: { work: { select: { title: true } } },
  });
}

/** How alike two titles are as typed, 0-1, ignoring a leading article and any subtitle: "left hand of darknes" ~ "The Left Hand of Darkness". */
function titleLikeness(a: string, b: string): number {
  const bare = (t: string) => norm(mainTitle(t)).replace(/^(the|a|an)\s+/, '');
  const x = bare(a);
  const y = bare(b);
  const longest = Math.max(x.length, y.length);
  return longest === 0 ? 0 : 1 - distance(x, y) / longest;
}

// A typo or a missing article is still the same book; "dune" is not "dune messiah".
const SAME_BOOK = 0.85;

/** One letter off a title the reader holds ("dunne" for "Dune"): probably that book, so ask before adding another. */
export function nearTypoOf<T extends { title: string }>(title: string, owned: T[]): T | undefined {
  const bare = (t: string) => norm(mainTitle(t)).replace(/^(the|a|an)\s+/, '');
  const x = bare(title);
  if (x.length < 4) return undefined;
  return owned.find((book) => {
    const y = bare(book.title);
    return y.length >= 4 && y !== x && distance(x, y) <= 1;
  });
}

/** The book already in the reader's library that this is, or undefined. */
export function ownedCopyOf<T extends { title: string }>(title: string, owned: T[]): T | undefined {
  // Or most of the title's words, none of them added ("klara and sun"): three or more, so "dune" is not "dune messiah".
  const typed = norm(title).split(' ').filter(Boolean);
  const coversTitle = (book: T) => {
    const words = norm(mainTitle(book.title)).split(' ').filter(Boolean);
    return typed.length >= 3 && typed.every((w) => words.includes(w)) && typed.length / words.length >= 0.7;
  };
  return owned
    .map((book) => ({ book, likeness: coversTitle(book) ? 1 : titleLikeness(title, book.title) }))
    .filter((c) => c.likeness >= SAME_BOOK)
    .sort((a, b) => b.likeness - a.likeness)[0]?.book;
}

/** Whether two author lists could be the same book's: either is unknown, or they share a name ("stephen king" ~ "Stephen King"). */
export function sameAuthors(held: string[], wanted: string[]): boolean {
  if (held.length === 0 || wanted.length === 0) return true;
  return held.some((h) => wanted.some((w) => norm(h).includes(norm(w)) || norm(w).includes(norm(h))));
}

/** Best metadata match for what the reader asked for: title first, author as a tie-breaker. */
export function bestCandidate(query: string, candidates: MetadataCandidate[]): { candidate: MetadataCandidate; score: number } | undefined {
  const [titlePart, authorPart] = query.split(/\s+by\s+/i);
  const scored = candidates.map((candidate, at) => {
    let score = titleScore(titlePart ?? query, candidate.title);
    if (authorPart && candidate.authors.some((a) => norm(a).includes(norm(authorPart)) || norm(authorPart).includes(norm(a)))) score += 10;
    // A box set or anthology that merely lists the title is not the book itself.
    const typedTitle = titlePart ?? query;
    if (/\b(collection|omnibus|anthology|complete works|box(?:ed)? set|boxset)\b/i.test(candidate.title) && !/\b(collection|omnibus|anthology|complete|box)/i.test(typedTitle)) score -= 40;
    // The title as typed, article and all ("the stand" is The Stand, not Stand).
    if (norm(titlePart ?? query) === norm(candidate.title)) score += 3;
    // A book by someone named like the title (an etcher called Piranesi) is rarely what a reader asking for the title means.
    const typed = norm(titlePart ?? query);
    if (!authorPart && typed.length >= 4 && candidate.authors.some((a) => norm(a).includes(typed))) score -= 12;
    return { candidate, score, at };
  });
  // Among equal matches, the one the search itself ranked first (it already weighs the credited author and the readers),
  // so "Dune" is Frank Herbert's novel, not a same-titled graphic novel that happens to carry a reader count.
  const best = scored.sort((a, b) => b.score - a.score || a.at - b.at)[0];
  return best && { candidate: best.candidate, score: best.score };
}

export class AddBookTool extends BaseTool<{ bookName: string; status?: string }, BookResult> {
  readonly category = 'library';
  readonly name = 'add_book';
  readonly description = "Finds a book by title (and author) and adds it to the reader's library as Want to Read.";

  async execute(input: { bookName: string; status?: string }, context: AIToolContext): Promise<AIToolResult<BookResult>> {
    const asked = (input.bookName || '').trim();
    if (!asked) return this.failure('Which book should I add?');
    // "it", "this", "that one" is the book just talked about, never a title to look up.
    if (/^(?:it|this|that|them|those|these|this one|that one|the book|this book|that book)$/i.test(asked.replace(/[.!?]+$/, ''))) {
      return this.failure("I'm not sure which book you mean by that. Tell me its title and I'll do it.");
    }

    // Already on their shelves, perhaps under a typo or without the article: say so, never add a second copy.
    const owned = await loadLibrary(context.userId);
    const typedTitle = (asked.split(/\s+by\s+/i)[0] ?? asked).trim();
    // "the stand by stephen king" is not the Stand they already hold if that one is someone else's.
    const wantedAuthor = /\s+by\s+(.+)$/i.exec(asked)?.[1]?.trim();
    const heldCopy = ownedCopyOf(typedTitle, owned);
    const existing = heldCopy && (!wantedAuthor || sameAuthors(heldCopy.authors, [wantedAuthor])) ? heldCopy : undefined;
    const nearby = !existing && !/\s+by\s+/i.test(asked) ? nearTypoOf(typedTitle, owned) : undefined;
    if (nearby) {
      return this.success(
        { title: nearby.title, workId: nearby._id },
        `${nearby.title} is already in your library (${STATUS_LABEL[nearby.status]}), so I didn't add "${typedTitle}". If you meant a different book, add its author, like "${typedTitle} by ...".`,
        { alreadyInLibrary: true },
      );
    }
    if (existing) {
      return this.success({ title: existing.title, workId: existing._id }, `${existing.title} is already in your library (${STATUS_LABEL[existing.status]}).`, { alreadyInLibrary: true });
    }

    const candidates = await searchBookMetadata(asked).catch(() => [] as MetadataCandidate[]);
    const best = bestCandidate(asked, candidates);
    // Never add some other book: below a confident match, say what was found instead.
    if (!best || best.score < 75) {
      const closest = candidates.slice(0, 3).map((c) => `"${c.title}"${c.authors[0] ? ` by ${c.authors[0]}` : ''}`);
      return this.failure(
        closest.length
          ? `I couldn't find a book called "${asked}". The closest were ${closest.join(', ')}. Tell me the full title (and author) and I'll add it.`
          : `I couldn't find a book called "${asked}". Check the spelling, or add the author ("${asked} by ...").`,
      );
    }

    const c = best.candidate;
    // The catalogue's own title for it may be the one already held (a copy added without a catalogue id).
    const heldTitle = ownedCopyOf(c.title, owned);
    const sameTitle = heldTitle && sameAuthors(heldTitle.authors, c.authors) ? heldTitle : undefined;
    if (sameTitle) {
      return this.success({ title: sameTitle.title, workId: sameTitle._id }, `${sameTitle.title} is already in your library (${STATUS_LABEL[sameTitle.status]}).`, { alreadyInLibrary: true });
    }
    const { dto, alreadyInLibrary } = await createWork(context.userId, {
      title: c.title,
      authors: c.authors,
      genres: c.genres ?? [],
      seriesName: c.seriesName ?? null,
      coverImageUrl: c.coverImageUrl,
      externalSource: c.externalSource,
      externalId: c.externalId,
      description: c.description ?? null,
      originalLanguage: c.originalLanguage ?? null,
      language: c.language ?? null,
      partsCount: c.partsCount ?? null,
      chaptersCount: c.chaptersCount ?? null,
      firstPublishYear: c.firstPublishYear ?? null,
      pageCount: c.pageCount ?? null,
      publisher: c.publisher ?? null,
    });
    const by = c.authors[0] ? ` by ${c.authors[0]}` : '';
    if (alreadyInLibrary) {
      // Not a failure: "add X and mark it read" carries on with the copy that's there.
      return this.success({ title: dto.title, workId: dto.id }, `${dto.title} is already in your library.`, { alreadyInLibrary: true });
    }
    return this.success(
      { title: dto.title, workId: dto.id, status: 'WANT_TO_READ' },
      `I've added ${dto.title}${by} to your library as Want to Read.`,
    );
  }
}

export class RemoveBookTool extends BaseTool<{ bookId: string }, BookResult> {
  readonly category = 'library';
  readonly name = 'remove_book';
  readonly description = "Removes a book from the reader's library (and its shelves). Reading history, notes and reviews are kept.";

  async execute(input: { bookId: string }, context: AIToolContext): Promise<AIToolResult<BookResult>> {
    const own = await ownBook(context.userId, input.bookId);
    if (!own) return this.failure("That book isn't in your library.");
    await deleteWork(context.userId, own.workId);
    return this.success({ title: own.work.title, workId: own.workId }, `I've removed ${own.work.title} from your library.`);
  }
}

/** "yesterday" / "last night" / an ISO date -> a Date; undefined when not given or unreadable. */
function finishedOn(when: string | undefined): Date | undefined {
  if (!when) return undefined;
  if (/^(yesterday|last night)$/i.test(when)) return new Date(Date.now() - 86_400_000);
  if (/^today$/i.test(when)) return new Date();
  const parsed = new Date(when);
  return Number.isNaN(parsed.getTime()) || parsed.getTime() > Date.now() + 86_400_000 ? undefined : parsed;
}

const dayName = (date: Date) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
};

export class UpdateStatusTool extends BaseTool<{ bookId: string; status: string; when?: string }, BookResult> {
  readonly category = 'library';
  readonly name = 'update_status';
  readonly description = 'Sets a book to Want to Read, Reading, Finished, or Did Not Finish.';

  async execute(input: { bookId: string; status: string; when?: string }, context: AIToolContext): Promise<AIToolResult<BookResult>> {
    const own = await ownBook(context.userId, input.bookId);
    if (!own) return this.failure("That book isn't in your library.");
    const status = toStatus(input.status);
    if (!status) {
      return this.failure(
        isPausedWord(input.status)
          ? `Bunko doesn't have a "paused" status, so ${own.work.title} stays as ${STATUS_LABEL[own.status as ReadingStatus]}. The choices are Want to Read, Reading, Finished and Did Not Finish.`
          : `I'm not sure which status you mean for ${own.work.title}. The choices are Want to Read, Reading, Finished and Did Not Finish.`,
      );
    }
    const title = own.work.title;
    if (own.status === status) {
      return this.success({ title, workId: own.workId, status }, `${title} is already marked ${STATUS_LABEL[status]}.`, { alreadyInStatus: true });
    }
    // "finished circe last night": the date it was finished, said back so it can be checked (R4-05).
    const finishedAt = status === 'FINISHED' ? finishedOn(input.when) : undefined;
    await updateWork(context.userId, own.workId, { status, ...(finishedAt ? { finishedAt } : {}) });
    const message =
      status === 'FINISHED'
        ? `I've marked ${title} as Finished${finishedAt ? `, ${dayName(finishedAt)}` : ''}. Congratulations on finishing it!`
        : `I've marked ${title} as ${STATUS_LABEL[status]}.`;
    return this.success({ title, workId: own.workId, status }, message, { previousStatus: own.status });
  }
}
