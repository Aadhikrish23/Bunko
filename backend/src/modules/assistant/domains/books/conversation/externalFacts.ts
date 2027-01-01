import { searchBookMetadata, type MetadataCandidate } from '../../../../metadata/metadata.service';
import { logger } from '../../../../../lib/logger';
import { titleScore } from '../text/match';

// Facts about a book from the catalogues Bunko already searches when adding one (Open Library and the
// others), so the assistant's answer about a book it doesn't hold a record of -- or a record that has no
// year, language or blurb -- rests on what the catalogue says, not on the model's memory of it. The
// books pack's counterpart of RoninArc's game-database lookup.

/** What reads as a book title in "tell me about X", "is X worth reading?", "something like X"... */
const ASKED_ABOUT: RegExp[] = [
  /\btell me (?:more )?about\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\b(?:more\s+)?(?:info|information|details)\s+(?:about|on)\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\bwhat(?:'s| is| are)\s+(.+?)\s+about\b/i,
  /\b(?:is|was|are)\s+(.+?)\s+(?:worth|good|any good|a good read|hard|long|slow|dark|sad|funny|scary|heavy|difficult)\b/i,
  /\bwould i (?:like|enjoy|love|hate)\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\bis\s+(.+?)\s+(?:for me|right for me|my (?:kind|type|taste)|something i)\b/i,
  /\bshould i (?:read|start|try)\s+(.+?)\s*(?:\s(?:or|next|first|before|after|if)\b|[?.!,]|$)/i,
  /\bwho(?:'?s| is)?\s+(?:the\s+)?(?:author of|writer of|wrote|written by|are the characters in)\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\bwhen (?:was|did)\s+(.+?)\s+(?:publish|written|come out|released)/i,
  /\b(?:books?|something|anything|novels?)?\s*(?:like|similar to)\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\bsummar(?:y|ize|ise)(?: of)?\s+(.+?)\s*(?:[?.!,]|$)/i,
  /\bhow long is\s+(.+?)\s*(?:[?.!,]|$)/i,
];

/** Words those patterns catch that aren't a book ("is it good", "something like that"). */
const NOT_A_BOOK =
  /^(?:it|this|that|this one|that one|this book|that book|the book|one|something|anything|more|them|these|those|him|her|there|next|first|now|today|tonight|later|again|soon|my (?:list|library|shelf)|(?:a|any|the) (?:book|novel|story)s?)$/i;

function cleanTitle(raw: string): string | null {
  // "the way of kings and when did it come out": the title stops where the next question starts.
  const title = raw
    .replace(/\s+and\s+(?:when|who|what|how|where|why|is|was|did|does|do|can)\b.*$/i, '')
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/^(?:the (?:book|novel)\s+)/i, '')
    // "percy jackson books is it good to read": the title stops before the follow-on question.
    .replace(/\s+(?:is|are|was|were|should|would|will|can|does)\s+(?:it|they|that|this|these|those|i)\b.*$/i, '')
    .replace(/\s+(?:books?|novels?|series)$/i, '')
    .trim();
  if (!title || title.length > 120 || NOT_A_BOOK.test(title)) return null;
  return title;
}

/** The book titles a question is about, in the order asked (a plain guess: the catalogue decides if they exist). */
export function titlesAsked(message: string): string[] {
  const found: string[] = [];
  for (const pattern of ASKED_ABOUT) {
    const raw = message.match(pattern)?.[1];
    const title = raw ? cleanTitle(raw) : null;
    if (title && !found.some((t) => t.toLowerCase() === title.toLowerCase())) found.push(title);
  }
  return found;
}

// How well a catalogue entry must match the title asked for before its facts are trusted as that book's.
const MIN_MATCH_SCORE = 75;

/** The catalogue entry that is the book asked about, if any is close enough; richer entries win ties. */
export function bestCandidate(title: string, candidates: MetadataCandidate[]): MetadataCandidate | undefined {
  // "Piranesi by Susanna Clarke": the title part is what is matched, the author part only breaks ties.
  const [asked, author] = title.split(/\s+by\s+/i);
  const richness = (c: MetadataCandidate) => (c.firstPublishYear ? 1 : 0) + (c.description ? 1 : 0) + (c.authors.length ? 1 : 0);
  return candidates
    .map((candidate) => ({
      candidate,
      score:
        titleScore(asked ?? title, candidate.title) +
        (author && candidate.authors.some((a) => a.toLowerCase().includes(author.trim().toLowerCase())) ? 5 : 0),
    }))
    // "Kumari by Va Keera" is not the Nepali living-goddess book of the same name: when an author is asked for and
    // the entry names authors, one of them must be that person (any word in common), or it is another book.
    .filter((s) => !author || s.candidate.authors.length === 0 || s.candidate.authors.some((a) => sharesWord(a, author)))
    .filter((s) => s.score >= MIN_MATCH_SCORE)
    .sort((a, b) => b.score - a.score || richness(b.candidate) - richness(a.candidate))[0]?.candidate;
}

function sharesWord(a: string, b: string): boolean {
  const words = (t: string) => t.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 3);
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w));
}

const BLURB_CHARS = 450;

/** One line of facts, only what the catalogue actually gives: nothing is filled in. */
export function describeCandidate(c: MetadataCandidate, options: { pages?: boolean } = {}): string {
  const parts = [
    c.authors.length ? `by ${c.authors.slice(0, 3).join(', ')}` : null,
    c.firstPublishYear ? `a catalogue edition dated ${c.firstPublishYear} (an edition date, not necessarily when the book first appeared: do not call it the original publication year)` : null,
    c.originalLanguage ? `originally in ${c.originalLanguage}` : null,
    c.seriesName ? `part of the ${c.seriesName} series` : null,
    c.partsCount ? `${c.partsCount} parts` : null,
    c.pageCount && options.pages !== false ? `${c.pageCount} pages` : null,
    c.publisher ? `published by ${c.publisher}` : null,
    c.genres && c.genres.length > 0 ? `genres: ${c.genres.slice(0, 4).join(', ')}` : null,
  ].filter(Boolean);
  // Open Library's description field is the book's own first sentence, not a blurb: left out.
  const blurb = c.externalSource === 'open-library' ? undefined : c.description?.replace(/\s+/g, ' ').trim();
  const shown = blurb ? `${blurb.slice(0, BLURB_CHARS)}${blurb.length > BLURB_CHARS ? '…' : ''}` : '';
  return `${c.title}${parts.length ? ` (${parts.join('; ')})` : ''}.${shown ? ` Catalogue blurb: ${shown}` : ''}`;
}

// A search is several seconds of catalogue calls; the answer shouldn't wait on it longer than this.
const LOOKUP_TIMEOUT_MS = 8_000;
const cache = new Map<string, { at: number; line: string | null }>();
const CACHE_MS = 60 * 60 * 1000;

async function lookUp(title: string, withPages: boolean): Promise<string | null> {
  const key = `${title.toLowerCase()}|${withPages ? 'p' : 'np'}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.line;
  let line: string | null = null;
  try {
    const results = await Promise.race([
      searchBookMetadata(title.split(/\s+by\s+/i)[0] ?? title),
      new Promise<MetadataCandidate[]>((resolve) => setTimeout(() => resolve([]), LOOKUP_TIMEOUT_MS)),
    ]);
    const best = bestCandidate(title, results);
    line = best ? describeCandidate(best, { pages: withPages }) : null;
    // Only a real answer is remembered: a timeout or an outage shouldn't hide the book for an hour.
    if (line || results.length > 0) cache.set(key, { at: Date.now(), line });
  } catch (error) {
    logger.warn({ err: error, title }, 'Book facts lookup failed');
  }
  return line;
}

/** Catalogue facts for up to two of the books a question names; empty when nothing matched or the catalogues were slow. */
export async function externalFactsFor(titles: string[], ownedTitles: string[] = []): Promise<string | undefined> {
  const lines = (await Promise.all(titles.slice(0, 2).map((t) => lookUp(t, !ownedTitles.includes(t))))).filter((l): l is string => l !== null);
  return lines.length ? lines.join('\n') : undefined;
}
