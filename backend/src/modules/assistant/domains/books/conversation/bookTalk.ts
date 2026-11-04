import { prisma } from '../../../../../config/prisma';
import { AppError } from '../../../../../lib/app-error';
import { logger } from '../../../../../lib/logger';
import { summarizeChapter } from '../../../../ai/chapter-summary.service';
import type { BookRecord } from '../data/library';
import { STATUS_LABEL } from '../data/status';
import { listJoin } from '../text/match';

// Talking about a book (not the reader's records of it): "tell me about X", "is it worth
// reading?", "summarize chapter 1". These get an answer, never a library search or a change --
// the planner once read "Chapter 1" as a title and replied "Nothing in your library matches".

/** Words that ask about a book itself. ("Who wrote X" is a fact the library holds, so the library answers it.) */
const BOOK_TALK =
  /\b(tell me (?:more )?about|what(?:'s| is| are)\b[^.?!]{0,60}\babout|what do you (?:know|think)|summar(?:y|ize|ise)|synopsis|plot|ending|worth (?:reading|a read|it|my time)|should i read|is (?:it|this|that|[^.?!]{1,60}) (?:good|worth|any good|long|hard|slow|scary|sad|funny|dark|heavy|difficult|a good read|a series)|who are the characters|when (?:was|did) [^.?!]{0,40}(?:publish|written|come out|released)|what happens|how (?:long|many pages)|explain|themes?|characters?|spoiler|recap|catch me up|genre)\b/i;

/** Questions about the reader's own records, which the library answers (or the planner handles). */
const ABOUT_MY_LIBRARY =
  /\b(my (?:library|shelf|shelves|list|books|collection|tbr|stats|reviews?|notes|ratings?)|do i (?:have|own)|did i|have i|i(?:'ve| have) (?:read|finished|rated|reviewed)|how many (?:books|pages|did|have))\b/i;

/** Asking to change something: not a question about the book. */
const CHANGE_WORDS =
  /\b(add|put|mark|set|move|remove|delete|rate|note|jot|create|make|start|finish|dnf|drop|take|save|log|change|update|clear|shelve|rename|undo)\b/i;

export function isBookTalk(message: string): boolean {
  return BOOK_TALK.test(message) && !ABOUT_MY_LIBRARY.test(message) && !CHANGE_WORDS.test(message);
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, first: 1, '1st': 1, two: 2, second: 2, '2nd': 2, three: 3, third: 3, '3rd': 3, four: 4, fourth: 4, '4th': 4,
  five: 5, fifth: 5, '5th': 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

const NUMBER = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})`;
const CHAPTER_REF = new RegExp(`\\b(?:chapter|ch\\.?)\\s*${NUMBER}\\b|\\b${NUMBER}\\s+chapter\\b`, 'i');
const SUMMARY_WORDS = /\b(summar(?:y|ize|ise)|recap|sum up|what (?:happens|happened|goes on|is it about|'?s it about)|tell me (?:what|about)|explain|go over|catch me up|gist)\b/i;

/** "summarize chapter 3 of X", "what happens in the first chapter", "give me a recap of ch 12". */
export function chapterSummaryAsk(message: string): { chapter: number } | undefined {
  if (!SUMMARY_WORDS.test(message)) return undefined;
  const match = message.match(CHAPTER_REF);
  if (!match) return undefined;
  const word = (match[1] ?? match[2] ?? '').toLowerCase();
  const chapter = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word];
  return chapter && chapter > 0 ? { chapter } : undefined;
}

/** The reply to a chapter-summary ask for one book: the summary, or a plain reason it can't be given. */
export async function chapterSummaryReply(userId: string, book: BookRecord, chapter: number): Promise<string> {
  try {
    const result = await summarizeChapter(userId, book._id, chapter);
    const note = result.partial ? ' (It’s a long chapter, so this is from its first part.)' : '';
    // A chapter titled only by its name still says which number was asked for.
    const label = /^(?:chapter|ch\.?)\s*\d/i.test(result.chapterLabel) ? result.chapterLabel : `Chapter ${chapter}, “${result.chapterLabel}”`;
    return `Here’s ${label} of ${book.title}, summarized by AI:\n\n${result.summary}${note}`;
  } catch (error) {
    if (error instanceof AppError) return error.message;
    logger.error({ err: error }, 'Chapter summary failed');
    return 'I couldn’t summarize that chapter just now. Please try again in a moment.';
  }
}

const SYNOPSIS_CHARS = 700;

/**
 * Verified facts about the books a question is about, from the reader's own records, so the model
 * doesn't guess them: author, genres, series, the blurb on file, and what the reader thinks of it.
 */
export async function factsAboutBooks(books: BookRecord[]): Promise<string | undefined> {
  if (books.length === 0) return undefined;
  const works = await prisma.work.findMany({
    where: { id: { in: books.map((b) => b._id) } },
    select: { id: true, description: true, originalLanguage: true },
  });
  const byId = new Map(works.map((w) => [w.id, w]));
  const lines = books.slice(0, 3).map((book) => {
    const work = byId.get(book._id);
    const parts = [
      book.authors.length ? `by ${listJoin(book.authors)}` : null,
      work?.originalLanguage ? `originally in ${work.originalLanguage}` : null,
      book.genres.length ? `genres: ${listJoin(book.genres.slice(0, 4))}` : null,
      book.seriesName ? `part of the ${book.seriesName} series` : null,
      `the reader’s status: ${STATUS_LABEL[book.status]}`,
      book.rating !== null ? `the reader rated it ${book.rating}/5` : null,
    ].filter(Boolean);
    const blurb = work?.description?.replace(/\s+/g, ' ').trim();
    const shown = blurb ? `${blurb.slice(0, SYNOPSIS_CHARS)}${blurb.length > SYNOPSIS_CHARS ? '…' : ''}` : '';
    return `${book.title}: ${parts.join('; ')}.${shown ? ` Blurb on file: ${shown}` : ''}`;
  });
  return lines.join('\n');
}

/** What this reader loved, wasn't taken by and is reading, so suggestions are theirs and not generic. */
export function tasteSummary(books: BookRecord[]): string | undefined {
  const loved = books.filter((b) => b.isFavourite || (b.rating ?? 0) >= 4);
  const disliked = books.filter((b) => b.status === 'DID_NOT_FINISH' || (b.rating !== null && b.rating <= 2));
  const reading = books.filter((b) => b.status === 'READING');
  if (loved.length + disliked.length + reading.length === 0) return undefined;
  const describe = (b: BookRecord) => `${b.title}${b.authors[0] ? ` (${b.authors[0]}${b.genres[0] ? `, ${b.genres[0]}` : ''})` : ''}`;
  const genreCounts = new Map<string, number>();
  for (const b of loved) for (const g of b.genres) genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
  const favouriteGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
  return [
    loved.length ? `Loved (rated 4+ or favourite): ${loved.slice(0, 8).map(describe).join('; ')}.` : null,
    favouriteGenres.length ? `Genres they favour: ${listJoin(favouriteGenres)}.` : null,
    disliked.length ? `Didn’t finish or rated low: ${disliked.slice(0, 5).map(describe).join('; ')}.` : null,
    reading.length ? `Reading now: ${reading.slice(0, 3).map(describe).join('; ')}.` : null,
  ]
    .filter(Boolean)
    .join('\n');
}
