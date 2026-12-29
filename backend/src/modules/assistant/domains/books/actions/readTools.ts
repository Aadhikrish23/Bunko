import { BaseTool } from '../../../sdk/BaseTool';
import type { AIToolContext } from '../../../sdk/AIToolContext';
import type { AIToolResult } from '../../../sdk/AIToolResult';
import conversationManager from '../../../conversation/ConversationManager';
import { loadLibrary, loadShelves, type BookRecord } from '../data/library';
import { STATUS_LABEL } from '../data/status';
import { answerFromLibrary, searchBooks, titlesOf } from '../conversation/libraryAnswers';
import { listJoin, namedTitles, norm } from '../text/match';

export class SearchLibraryTool extends BaseTool<{ searchValue: string }, { titles: string[] }> {
  readonly category = 'library';
  readonly name = 'search_library';
  readonly description = "Finds books in the reader's library by title, author, genre, series or shelf.";

  async execute(input: { searchValue: string }, context: AIToolContext): Promise<AIToolResult<{ titles: string[] }>> {
    const term = (input.searchValue || '').trim();
    if (!term) return this.failure('What should I look for in your library?');
    const found = searchBooks(term, await loadLibrary(context.userId));
    const titles = found.map((b) => b.title);
    if (found.length === 0) return this.success({ titles }, `Nothing in your library matches "${term}".`);
    const detail = found.length <= 5 ? found.map((b) => `${b.title} (${STATUS_LABEL[b.status]})`).join(', ') : titlesOf(found);
    return this.success({ titles }, `${found.length === 1 ? 'One book matches' : `${found.length} books match`} "${term}": ${detail}.`);
  }
}

export class LibraryQuestionTool extends BaseTool<{ question?: string }, { answered: boolean }> {
  readonly category = 'library';
  readonly name = 'library_question';
  readonly description = "Answers a question about the reader's own library from their data.";

  async execute(input: { question?: string }, context: AIToolContext): Promise<AIToolResult<{ answered: boolean }>> {
    const [books, shelves, session] = await Promise.all([
      loadLibrary(context.userId),
      loadShelves(context.userId),
      conversationManager.getOrCreateSession(context.userId),
    ]);
    const answer = await answerFromLibrary(input.question ?? '', {
      userId: context.userId,
      books,
      shelves,
      currentTitle: session.references.currentBook?.displayName ?? null,
    });
    if (answer) return this.success({ answered: true }, answer);
    const by = (s: BookRecord['status']) => books.filter((b) => b.status === s).length;
    return this.success(
      { answered: false },
      `I'm not sure how to answer that from your library. You have ${books.length} books (${by('READING')} reading, ${by('WANT_TO_READ')} want to read, ${by('FINISHED')} finished). Try asking what you're reading, what's on your Want to Read list, or what you rated a book.`,
    );
  }
}

const WAITING = 'waiting';

interface Pick {
  book: BookRecord;
  score: number;
  reason: string;
}

/**
 * Why a to-read book suits this reader: a book they named ("something like Piranesi") first,
 * then authors and genres of what they loved, then series they're already in.
 */
// A shared "Fiction" says nothing about taste: only a specific genre counts as a reason.
const BROAD_GENRES = new Set(['fiction', 'nonfiction', 'non fiction', 'general', 'literature', 'novel', 'novels', 'books', 'juvenile fiction', 'adult']);
const specific = (g: string) => !BROAD_GENRES.has(norm(g));

function rankToRead(books: BookRecord[], hint: string): Pick[] {
  const loved = books.filter((b) => b.isFavourite || (b.rating ?? 0) >= 4);
  const lovedAuthors = new Map<string, string>();
  for (const b of loved) for (const a of b.authors) lovedAuthors.set(norm(a), b.title);
  const lovedGenres = new Map<string, number>();
  for (const b of loved) for (const g of b.genres.filter(specific)) lovedGenres.set(norm(g), (lovedGenres.get(norm(g)) ?? 0) + 1);
  const finishedSeries = new Set(books.filter((b) => b.status === 'FINISHED' && b.seriesName).map((b) => norm(b.seriesName!)));
  // "like Piranesi": the reader's own copy of the book they named, if they have it.
  const like = namedTitles(hint, books.map((b) => b.title))
    .map((t) => books.find((b) => b.title === t))
    .find((b): b is BookRecord => Boolean(b));
  const hintWords = norm(hint)
    .split(' ')
    .filter((w) => w.length >= 4 && !(like && norm(like.title).includes(w)));

  return books
    .filter((b) => b.status === 'WANT_TO_READ' && b !== like)
    .map((book) => {
      let score = 0;
      let reason = WAITING;
      const author = book.authors.find((a) => lovedAuthors.has(norm(a)));
      const genre = book.genres.filter(specific).find((g) => lovedGenres.has(norm(g)));
      const likeAuthor = like && book.authors.find((a) => like.authors.some((x) => norm(x) === norm(a)));
      const likeGenre = like && book.genres.filter(specific).find((g) => like.genres.some((x) => norm(x) === norm(g)));
      if (likeAuthor) {
        score += 8;
        reason = `it's by ${likeAuthor}, like ${like!.title}`;
      } else if (likeGenre) {
        score += 7;
        reason = `it's ${likeGenre}, like ${like!.title}`;
      } else if (book.seriesName && finishedSeries.has(norm(book.seriesName))) {
        score += 5;
        reason = `you've already finished a book in the ${book.seriesName} series`;
      } else if (author) {
        score += 4;
        reason = `you loved ${lovedAuthors.get(norm(author))}, also by ${author}`;
      } else if (genre) {
        score += 2 + (lovedGenres.get(norm(genre)) ?? 0) * 0.1;
        reason = `you've rated ${genre} books highly`;
      }
      // "something fantasy", "a short one by Le Guin": words that match the book itself count most.
      const fields = norm([book.title, ...book.authors, ...book.genres, book.seriesName ?? ''].join(' '));
      if (hintWords.some((w) => fields.includes(w))) score += 6;
      // Older additions first among equals: they've waited longest.
      score += Math.min(1, (Date.now() - book.addedAt.getTime()) / (365 * 86_400_000));
      return { book, score, reason };
    })
    .sort((a, b) => b.score - a.score);
}

export const MOOD_STOPWORDS = new Set(['what', 'should', 'read', 'next', 'something', 'recommend', 'suggest', 'book', 'books', 'good', 'give', 'want', 'would', 'could', 'about', 'with', 'that', 'this', 'your', 'some', 'anything', 'tonight', 'like', 'similar', 'more', 'else', 'please', 'have', 'need', 'looking', 'pick', 'right', 'time', 'little', 'bit', 'very', 'really', 'just', 'than', 'then', 'them', 'from', 'into', 'ones', 'mood', 'feel', 'feeling', 'kind', 'sort', 'which', 'slump', 'reading', 'read', 'next', 'should', 'ideas', 'idea', 'lately', 'weeks', 'nothing', 'grabs', 'stuck', 'bored', 'pick', 'help', 'anything', 'hasnt', 'havent', 'ugh']);

/** Nothing on the Want to Read list: say so, and point at what the reader's own ratings suggest, instead of promising ideas that follow nowhere. */
function emptyListIdeas(books: { title: string; authors: string[]; rating: number | null }[]): string {
  const loved = books.filter((b) => (b.rating ?? 0) >= 4 && b.authors[0]).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
  const head = 'Your Want to Read list is empty, so there is nothing of yours to pick from.';
  return loved
    ? `${head} You rated ${loved.title} ${loved.rating} stars, so more by ${loved.authors[0]} could be a good next read: search their name in the top bar to see their books.`
    : `${head} Tell me a book you loved, or search an author or a subject in the top bar, and add a few to Want to Read; then I can pick from them.`;
}

export class RecommendBooksTool extends BaseTool<{ query?: string }, { titles: string[] }> {
  readonly category = 'recommendation';
  readonly name = 'recommend_books';
  readonly description = "Suggests what to read next from the reader's Want to Read list and their own taste.";

  async execute(input: { query?: string }, context: AIToolContext): Promise<AIToolResult<{ titles: string[] }>> {
    const books = await loadLibrary(context.userId);
    const ranked = rankToRead(books, input.query ?? '');
    if (ranked.length === 0) {
      return this.success(
        { titles: [] },
        books.length === 0
          ? 'Add a few books first and I can suggest what to read next.'
          : emptyListIdeas(books),
      );
    }
    // A mood or topic they asked for ("something cozy"): say plainly when nothing on the list is described that way.
    const named = norm(namedTitles(input.query ?? '', books.map((b) => b.title)).join(' '));
    const mood = /\b(?:like|similar|by)\b/i.test(input.query ?? '')
      ? []
      : norm(input.query ?? '')
          .split(' ')
          .filter((w) => w.length >= 4 && !MOOD_STOPWORDS.has(w) && !named.includes(w));
    const matches = (p: Pick) => {
      const fields = norm([p.book.title, ...p.book.authors, ...p.book.genres, p.book.seriesName ?? ''].join(' '));
      return mood.some((w) => fields.includes(w));
    };
    const moodNote =
      mood.length > 0 && !ranked.some(matches)
        ? `None of your books is described as ${listJoin(mood.slice(0, 3))}, so I can't match that mood from your list; going by your taste instead.\n\n`
        : '';
    const byLine = (p: Pick) => `${p.book.title}${p.book.authors[0] ? ` by ${p.book.authors[0]}` : ''}`;
    // Only real reasons are given; with none, say once why these ones.
    const reasoned = ranked.filter((p) => p.reason !== WAITING).slice(0, 3);
    if (reasoned.length > 0) {
      const others = ranked.filter((p) => p.reason === WAITING).slice(0, 6);
      const lines = reasoned.map((p) => `- ${byLine(p)}: ${p.reason}.`);
      const also = others.length ? `\n\nAlso waiting on your list: ${others.map((p) => p.book.title).join(', ')}.` : '';
      return this.success({ titles: reasoned.map((p) => p.book.title) }, `${moodNote}From your Want to Read list, I'd start with:\n${lines.join('\n')}${also}`);
    }
    const picks = ranked.slice(0, 3);
    return this.success(
      { titles: picks.map((p) => p.book.title) },
      `${moodNote}${books.some((b) => b.isFavourite || (b.rating ?? 0) >= 4) ? 'None of these shares an author or genre with the books you rated highly, so here are the ones that have waited longest' : "You haven't rated anything highly yet, so I can't tell your taste; here are the ones that have waited longest"} on your Want to Read list:\n${picks.map((p) => `- ${byLine(p)}`).join('\n')}`,
    );
  }
}
