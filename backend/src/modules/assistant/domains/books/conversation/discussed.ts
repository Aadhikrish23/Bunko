import { MENTIONS_POINTER } from '../pipeline/patterns';
import { namedTitles } from '../text/match';
import { titlesAsked } from './externalFacts';

/**
 * The book the reader is still talking about, held or not: the newest one they named, looking back
 * only through turns that point at it ("that book", "is it good?").
 */
export function discussedBook(recent: { user: string }[], titles: string[]): string | null {
  for (let i = recent.length - 1; i >= 0; i--) {
    const said = recent[i]!.user;
    const title = namedTitles(said, titles)[0] ?? titlesAsked(said)[0];
    if (title) return title;
    if (!MENTIONS_POINTER.test(said)) return null;
  }
  return null;
}
