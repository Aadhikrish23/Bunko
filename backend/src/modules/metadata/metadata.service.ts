import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { platform } from '../../platform';
import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../../lib/app-error';
import { cleanIsbn, isbnForms, tamilSpellings, toOpenLibraryLanguage } from './search-helpers';
import { searchBooksOnWeb, webSearchEnabled } from './web-search';
import { saveToCatalogue, searchLocalCatalogue, tidyCandidates } from './local-catalogue';

export interface MetadataCandidate {
  externalSource: string;
  externalId: string;
  title: string;
  authors: string[];
  coverImageUrl: string | null;
  firstPublishYear: number | null;
  description?: string | null;
  seriesName?: string | null;
  seriesPosition?: number | null;
  originalLanguage?: string | null;
  language?: string | null;
  partsCount?: number | null;
  chaptersCount?: number | null;
  /** What a book page tells the reader (R16-05); only what the catalogue states. */
  pageCount?: number | null;
  publisher?: string | null;
  genres?: string[];
  /** How many of a catalogue's readers have the book (Hardcover says), to order books that share a title. */
  readers?: number;
  /** Found on the open web without an ISBN that confirms it (T-175): shown with a "please confirm" note. */
  unconfirmed?: boolean;
}

export interface RelatedBook {
  title: string;
  authors: string[];
  coverImageUrl: string | null;
  description: string | null;
  externalSource: string;
  externalId: string | null;
  firstPublishYear?: number | null;
}

export interface RelatedDiscoveryResult {
  seriesName: string;
  books: RelatedBook[];
}

const MAX_RESULTS = 20;
const REQUEST_TIMEOUT_MS = 4000;
const SPARQL_TIMEOUT_MS = 8000;
const APP_USER_AGENT = 'Bunko/1.0 (https://github.com/bunko-app/bunko; contact@bunko.local)';

const LANGUAGE_NAME_MAP: Record<string, string> = {
  en: 'English', eng: 'English', english: 'English',
  ja: 'Japanese', jpn: 'Japanese', japanese: 'Japanese',
  ta: 'Tamil', tam: 'Tamil', tamil: 'Tamil',
  hi: 'Hindi', hin: 'Hindi', hindi: 'Hindi',
  es: 'Spanish', spa: 'Spanish', spanish: 'Spanish',
  fr: 'French', fre: 'French', fra: 'French', french: 'French',
  de: 'German', ger: 'German', deu: 'German', german: 'German',
  zh: 'Chinese', zho: 'Chinese', chi: 'Chinese', chinese: 'Chinese',
  ru: 'Russian', rus: 'Russian', russian: 'Russian',
  ar: 'Arabic', ara: 'Arabic', arabic: 'Arabic',
  pt: 'Portuguese', por: 'Portuguese', portuguese: 'Portuguese',
  it: 'Italian', ita: 'Italian', italian: 'Italian',
  ko: 'Korean', kor: 'Korean', korean: 'Korean',
};

export function normalizeLanguageName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (LANGUAGE_NAME_MAP[cleaned]) {
    return LANGUAGE_NAME_MAP[cleaned];
  }
  try {
    const displayNames = new Intl.DisplayNames(['en'], { type: 'language' });
    const resolved = displayNames.of(cleaned);
    if (resolved && resolved.toLowerCase() !== cleaned) {
      return resolved;
    }
  } catch {
    // ignore invalid locale code
  }
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function parsePartsAndChapters(desc: string | null | undefined): { partsCount: number | null; chaptersCount: number | null } {
  if (!desc) return { partsCount: null, chaptersCount: null };
  let partsCount: number | null = null;
  let chaptersCount: number | null = null;

  const chapMatch = desc.match(/(\d+)\s*(?:chapters|chapter)/i);
  if (chapMatch && chapMatch[1]) {
    chaptersCount = parseInt(chapMatch[1], 10);
  }

  const partMatch = desc.match(/(\d+)\s*(?:parts|part|volumes|volume|vols|vol)/i);
  if (partMatch && partMatch[1]) {
    partsCount = parseInt(partMatch[1], 10);
  }

  return { partsCount, chaptersCount };
}

// Subjects and categories as catalogues give them are mostly shelving noise ("Accessible book", "Protected DAISY",
// "Large type books"); what is left is the few real genres, short and in a sensible case.
const NOISY_SUBJECT = /(accessible|protected|daisy|large type|reading level|nyt|bestseller|in library|library|specimens?|schools?|study guide|textbook|collection|translations? into|juvenile literature|lending|open library|new york times|^fiction, general$|^general$)/i;

export function cleanSubjects(raw: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw ?? []) {
    // "Fiction / Fantasy / Epic" is a path: its last step is the genre.
    // ("Magic in fiction" is "Magic".)
    const subject = (item.split(/\s*(?:\/|--)\s*/).pop() ?? item).trim().replace(/\s+in fiction$/i, '');
    if (!subject || subject.length > 28 || NOISY_SUBJECT.test(subject)) continue;
    // Another language's heading ("Ficción", "Ciencia-ficción", "Anarquismo") is not a genre of an English listing.
    if (/[^\x00-\x7F]/.test(subject) || /^(?:anarquismo|ciencia|ficci|literatura|roman|belletristik)/i.test(subject)) continue;
    const display = subject.charAt(0).toUpperCase() + subject.slice(1);
    if (seen.has(display.toLowerCase())) continue;
    seen.add(display.toLowerCase());
    out.push(display);
    if (out.length >= 5) break;
  }
  return out;
}

function cleanDescription(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// -----------------------------------------------------------------------------
// Tier 1: Google Books API (Optional — active if GOOGLE_BOOKS_API_KEY is set)
// -----------------------------------------------------------------------------

interface GoogleBooksItem {
  id: string;
  volumeInfo?: {
    title?: string;
    authors?: string[];
    publishedDate?: string;
    description?: string;
    language?: string;
    pageCount?: number;
    categories?: string[];
    publisher?: string;
    imageLinks?: {
      thumbnail?: string;
      smallThumbnail?: string;
    };
  };
}

interface GoogleBooksSearchResponse {
  items?: GoogleBooksItem[];
}

function toGoogleCandidate(item: GoogleBooksItem, targetLang?: string): MetadataCandidate {
  const info = item.volumeInfo ?? {};
  const rawCover = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null;
  const coverImageUrl = rawCover ? rawCover.replace(/^http:\/\//i, 'https://') : null;

  let firstPublishYear: number | null = null;
  if (info.publishedDate) {
    const parsed = parseInt(info.publishedDate.slice(0, 4), 10);
    if (!Number.isNaN(parsed)) firstPublishYear = parsed;
  }

  const description = info.description ? cleanDescription(info.description) : null;
  const { partsCount, chaptersCount } = parsePartsAndChapters(description);

  const detectedLang = normalizeLanguageName(info.language);
  const userLang = targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : null;

  return {
    externalSource: 'google-books',
    externalId: item.id,
    title: info.title ?? 'Untitled',
    authors: info.authors ?? [],
    coverImageUrl,
    firstPublishYear,
    description,
    // Google gives the edition's language, which says nothing about the original.
    originalLanguage: null,
    language: userLang || detectedLang || 'English',
    partsCount,
    chaptersCount,
    pageCount: info.pageCount && info.pageCount > 0 ? info.pageCount : null,
    publisher: info.publisher ?? null,
    genres: cleanSubjects(info.categories),
  };
}

// The free quota is daily: once Google says it is gone, asking again only adds a second to every search.
const GOOGLE_REST_MS = 60 * 60 * 1000;
let googleRestingUntil = 0;

export function googleBooksResting(): boolean {
  return Date.now() < googleRestingUntil;
}

export async function searchGoogleBooks(query: string, apiKey: string, targetLang?: string): Promise<MetadataCandidate[]> {
  if (googleBooksResting()) return [];
  let url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${MAX_RESULTS}&key=${encodeURIComponent(apiKey)}`;
  if (targetLang && targetLang !== 'all') {
    url += `&langRestrict=${encodeURIComponent(targetLang)}`;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    if (response.status === 429) googleRestingUntil = Date.now() + GOOGLE_REST_MS;
    logger.warn({ status: response.status }, 'Google Books search returned non-2xx response');
    return [];
  }
  noteAnswered();
  const body = (await response.json()) as GoogleBooksSearchResponse;
  if (!body.items || !Array.isArray(body.items)) return [];
  const validItems = body.items.filter((item) => item.volumeInfo?.title && item.volumeInfo.title !== 'undefined');
  return validItems.slice(0, MAX_RESULTS).map((item) => toGoogleCandidate(item, targetLang));
}

async function fetchGoogleBooksDescription(volumeId: string): Promise<string | null> {
  const apiKey = env.GOOGLE_BOOKS_API_KEY;
  const url = `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(volumeId)}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) return null;
    const body = (await response.json()) as GoogleBooksItem;
    return body.volumeInfo?.description ? cleanDescription(body.volumeInfo.description) : null;
  } catch (err) {
    logger.warn({ err }, 'Google Books volume-detail request failed');
    return null;
  }
}

// -----------------------------------------------------------------------------
// Hardcover API (GraphQL provider — active if HARDCOVER_API_KEY is configured)
// -----------------------------------------------------------------------------

interface HardcoverBook {
  users_count?: number;
  id: number;
  title: string;
  description?: string;
  release_year?: number;
  release_date?: string;
  image?: {
    url?: string;
  };
  contributions?: {
    contribution?: string | null;
    author?: {
      name?: string;
    };
  }[];
}

interface HardcoverGraphQLResponse {
  data?: {
    books?: HardcoverBook[];
    books_by_pk?: HardcoverBook;
  };
}

function toHardcoverCandidate(book: HardcoverBook, targetLang?: string): MetadataCandidate {
  const authors: string[] = [];
  if (book.contributions && Array.isArray(book.contributions)) {
    for (const c of book.contributions) {
      if (c.author?.name) authors.push(c.author.name);
    }
  }

  let firstPublishYear: number | null = null;
  if (book.release_year) {
    firstPublishYear = book.release_year;
  } else if (book.release_date) {
    const parsed = parseInt(book.release_date.slice(0, 4), 10);
    if (!Number.isNaN(parsed)) firstPublishYear = parsed;
  }

  const description = book.description ? cleanDescription(book.description) : null;
  const { partsCount, chaptersCount } = parsePartsAndChapters(description);
  const userLang = targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : null;

  return {
    ...(book.users_count ? { readers: book.users_count } : {}),
    externalSource: 'hardcover',
    externalId: String(book.id),
    title: book.title,
    authors,
    coverImageUrl: book.image?.url ?? null,
    firstPublishYear,
    description,
    originalLanguage: null, // not something the provider says; never guessed
    language: userLang || 'English',
    partsCount,
    chaptersCount,
  };
}

function generateTitleVariants(str: string): string[] {
  const trimmed = str.trim();
  const lower = trimmed.toLowerCase();
  const words = lower.split(/\s+/);

  const titleCase1 = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const minor = new Set(['of', 'the', 'a', 'an', 'in', 'on', 'at', 'for', 'to', 'and', 'or', 'by', 'with']);
  const titleCase2 = words
    .map((w, idx) => {
      if (idx > 0 && minor.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');

  return Array.from(new Set([trimmed, lower, titleCase1, titleCase2, trimmed.toUpperCase()]));
}

interface HardcoverHit {
  document?: {
    id?: string | number;
    title?: string;
    author_names?: string[];
    release_year?: number;
    pages?: number;
    users_count?: number;
    description?: string;
    image?: { url?: string };
    featured_series?: { position?: number; series?: { name?: string } };
  };
}

/**
 * Hardcover's own search tolerates spellings ("Velpari" finds "Velpaari") and states each volume's number.
 * It is fuzzy enough to return anything, so a hit must have a title or series word close to one typed.
 */
export function hardcoverHitsToCandidates(query: string, hits: HardcoverHit[], targetLang?: string): MetadataCandidate[] {
  const userLang = targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : null;
  return hits.flatMap(({ document: d }) => {
    if (!d?.id || !d.title) return [];
    const series = d.featured_series?.series?.name ?? null;
    if (queryCoverage(query, `${d.title} ${series ?? ''}`, []) === 0) return [];
    const position = d.featured_series?.position;
    return [
      {
        ...(d.users_count ? { readers: d.users_count } : {}),
        externalSource: 'hardcover',
        externalId: String(d.id),
        title: d.title,
        authors: d.author_names ?? [],
        coverImageUrl: d.image?.url ?? null,
        firstPublishYear: d.release_year ?? null,
        pageCount: d.pages ?? null,
        description: d.description ? cleanDescription(d.description) : null,
        seriesName: series,
        seriesPosition: position && Number.isInteger(position) && position > 0 ? position : null,
        originalLanguage: null,
        language: userLang || 'English',
      },
    ];
  });
}

async function searchHardcoverAnyway(query: string, apiKey: string, targetLang?: string): Promise<MetadataCandidate[]> {
  try {
    const response = await fetch('https://api.hardcover.app/v1/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'User-Agent': APP_USER_AGENT },
      body: JSON.stringify({
        query: 'query Find($q: String!) { search(query: $q, query_type: "Book", per_page: 8) { results } }',
        variables: { q: query },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { data?: { search?: { results?: { hits?: HardcoverHit[] } } } };
    return hardcoverHitsToCandidates(query, body.data?.search?.results?.hits ?? [], targetLang);
  } catch (err) {
    logger.warn({ err }, 'Hardcover loose search failed');
    return [];
  }
}

async function searchHardcover(query: string, apiKey: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const variants = generateTitleVariants(query);

  const gqlQuery = `
    query SearchBooks($titles: [String!]!) {
      books(where: {title: {_in: $titles}}, order_by: {users_count: desc}, limit: ${MAX_RESULTS}) {
        id
        title
        description
        release_date
        users_count
        image {
          url
        }
        contributions {
          author {
            name
          }
        }
      }
    }
  `;

  try {
    const response = await fetch('https://api.hardcover.app/v1/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': APP_USER_AGENT,
      },
      body: JSON.stringify({
        query: gqlQuery,
        variables: { titles: variants },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      logger.warn({ status: response.status }, 'Hardcover API search returned non-2xx response');
      return [];
    }

    noteAnswered();
    const body = (await response.json()) as HardcoverGraphQLResponse;
    if (!body.data?.books || !Array.isArray(body.data.books)) return [];
    const exact = body.data.books.slice(0, MAX_RESULTS).map((b) => toHardcoverCandidate(b, targetLang));
    // Few books have exactly this title (a series name, another spelling): ask the search that allows for that too.
    // Counted in books, not records: four copies of one entry are not three answers.
    if (tidyResults(query, exact).length >= 3) return exact;
    const loose = await searchHardcoverAnyway(query, apiKey, targetLang);
    return [...exact, ...loose.filter((c) => !exact.some((e) => e.externalId === c.externalId))];
  } catch (err) {
    logger.warn({ err }, 'Hardcover API search request failed');
    return [];
  }
}

async function searchHardcoverByIsbn(isbn: string, apiKey: string): Promise<MetadataCandidate[]> {
  // An ISBN names one edition; the book it belongs to carries the title, authors and description.
  const field = isbn.length === 13 ? 'isbn_13' : 'isbn_10';
  const query = `
    query ByIsbn($isbn: String!) {
      editions(where: {${field}: {_eq: $isbn}}, limit: 1) {
        book { id title description release_year users_count image { url } contributions { contribution author { name } } }
      }
    }
  `;
  try {
    const response = await fetch('https://api.hardcover.app/v1/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'User-Agent': APP_USER_AGENT },
      body: JSON.stringify({ query, variables: { isbn } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, 'Hardcover ISBN lookup returned non-2xx response');
      return [];
    }
    const body = (await response.json()) as { data?: { editions?: { book?: HardcoverBook }[] } };
    // Introduction writers, translators and the like carry a role; the authors don't.
    return (body.data?.editions ?? []).flatMap(({ book }) => {
      if (!book) return [];
      const authors = book.contributions?.filter((c) => !c.contribution || /^author$/i.test(c.contribution));
      return [toHardcoverCandidate(authors?.length ? { ...book, contributions: authors } : book)];
    });
  } catch (err) {
    logger.warn({ err }, 'Hardcover ISBN lookup failed');
    return [];
  }
}

async function fetchHardcoverDescription(bookId: string): Promise<string | null> {
  const apiKey = env.HARDCOVER_API_KEY;
  if (!apiKey) return null;

  const parsedId = parseInt(bookId, 10);
  if (Number.isNaN(parsedId)) return null;

  const gqlQuery = `
    query GetBook($id: Int!) {
      books_by_pk(id: $id) {
        description
      }
    }
  `;

  try {
    const response = await fetch('https://api.hardcover.app/v1/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': APP_USER_AGENT,
      },
      body: JSON.stringify({
        query: gqlQuery,
        variables: { id: parsedId },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) return null;
    const body = (await response.json()) as HardcoverGraphQLResponse;
    return body.data?.books_by_pk?.description ? cleanDescription(body.data.books_by_pk.description) : null;
  } catch (err) {
    logger.warn({ err }, 'Hardcover book-detail request failed');
    return null;
  }
}

// -----------------------------------------------------------------------------
// Tier 2: Open Library (Default free primary provider)
// -----------------------------------------------------------------------------

interface OpenLibraryDoc {
  key: string;
  title: string;
  author_name?: string[];
  cover_i?: number;
  cover_edition_key?: string;
  isbn?: string[];
  first_publish_year?: number;
  first_sentence?: string | string[] | { value?: string };
  number_of_pages_median?: number;
  subject?: string[];
  publisher?: string[];
  edition_count?: number;
}

interface OpenLibrarySearchResponse {
  docs: OpenLibraryDoc[];
}

interface OpenLibraryWorkDetail {
  description?: string | { value: string };
}

const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';
const OPEN_LIBRARY_WORKS_URL = 'https://openlibrary.org/works';

function toOpenLibraryCandidate(doc: OpenLibraryDoc, targetLang?: string): MetadataCandidate {
  let coverImageUrl: string | null = null;
  if (doc.cover_i) {
    coverImageUrl = `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`;
  } else if (doc.cover_edition_key) {
    coverImageUrl = `https://covers.openlibrary.org/b/olid/${doc.cover_edition_key}-M.jpg`;
  } else if (doc.isbn && doc.isbn.length > 0) {
    coverImageUrl = `https://covers.openlibrary.org/b/isbn/${doc.isbn[0]}-M.jpg`;
  }

  let description: string | null = null;
  if (doc.first_sentence) {
    if (typeof doc.first_sentence === 'string') {
      description = doc.first_sentence;
    } else if (Array.isArray(doc.first_sentence) && doc.first_sentence.length > 0 && doc.first_sentence[0]) {
      description = doc.first_sentence[0];
    } else if (typeof doc.first_sentence === 'object' && 'value' in doc.first_sentence && typeof doc.first_sentence.value === 'string') {
      description = doc.first_sentence.value;
    }
  }

  const { partsCount, chaptersCount } = parsePartsAndChapters(description);
  const userLang = targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : null;

  return {
    externalSource: 'open-library',
    externalId: doc.key.replace('/works/', ''),
    title: doc.title,
    authors: doc.author_name ?? [],
    coverImageUrl,
    firstPublishYear: doc.first_publish_year ?? null,
    description,
    originalLanguage: null, // not something the provider says; never guessed
    language: userLang || 'English',
    partsCount,
    chaptersCount,
    pageCount: doc.number_of_pages_median && doc.number_of_pages_median > 0 ? doc.number_of_pages_median : null,
    publisher: doc.publisher?.[0] ?? null,
    genres: cleanSubjects(doc.subject),
  };
}

// Open Library's free-text q= ranks long, common-word titles poorly ("tomorrow and tomorrow and
// tomorrow" returned Macbeth editions first), so a title= search runs alongside it and the two
// are merged; searchBookMetadata then ranks by how closely each title matches.
async function searchOpenLibrary(query: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const generalSearch = searchOpenLibraryBy('q', query, targetLang);
  const titleSearch = searchOpenLibraryBy('title', query, targetLang);
  // Two or three plain words can be a person ("ursula le guin"): Open Library's author search lists her books, where
  // the title search finds only the one book that happens to carry her name.
  const words = query.trim().split(/\s+/);
  const looksLikeAName = words.length >= 2 && words.length <= 3 && words.every((w) => /^[\p{L}.'’-]{2,}$/u.test(w)) && !/^(?:the|a|an|of|and)$/i.test(words[0]!);
  const authorSearch = looksLikeAName ? searchOpenLibraryBy('author', query, targetLang) : Promise.resolve([] as MetadataCandidate[]);
  // The title search answers in about a second; the free-text one can take four. Once the title search
  // has results, the free-text one gets a short moment more, not its full wait; with none (a typo), it is
  // all there is, so it is waited for.
  const [byTitle, byAuthor] = await Promise.all([titleSearch, authorSearch]);
  const general = await Promise.race([
    generalSearch,
    new Promise<MetadataCandidate[]>((resolve) => setTimeout(() => resolve([]), byTitle.length > 0 ? 1_800 : 5_000)),
  ]);
  const seen = new Set<string>();
  return [...byTitle, ...byAuthor, ...general].filter((c) => {
    const key = c.externalId || `${c.title}|${c.authors.join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Open Library timing out once means the next searches would each wait the full timeout as well: skip it for a minute.
let openLibraryRestingUntil = 0;
const OPEN_LIBRARY_REST_MS = 60_000;

async function searchOpenLibraryBy(param: 'q' | 'title' | 'author', query: string, targetLang?: string): Promise<MetadataCandidate[]> {
  if (Date.now() < openLibraryRestingUntil) {
    noteUnreachable();
    return [];
  }
  const fields = 'key,title,author_name,cover_i,cover_edition_key,first_publish_year,isbn,first_sentence,number_of_pages_median,subject,publisher';
  let url = `${OPEN_LIBRARY_SEARCH_URL}?${param}=${encodeURIComponent(query)}&limit=${MAX_RESULTS}&fields=${fields}`;
  if (targetLang && targetLang !== 'all') {
    url += `&language=${encodeURIComponent(toOpenLibraryLanguage(targetLang))}`;
  }

  // Open Library drops or stalls a request now and then; one more try is cheaper than falling to the other catalogues.
  let response: globalThis.Response | null = null;
  for (let attempt = 0; attempt < 2 && !response?.ok; attempt++) {
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) logger.warn({ status: response.status }, 'Open Library returned a non-2xx response');
    } catch (err) {
      logger.warn({ err }, 'Open Library request failed');
      response = null;
      // A request that timed out would only time out again; one that was dropped is worth a second try.
      if (err instanceof Error && err.name === 'TimeoutError') {
        openLibraryRestingUntil = Date.now() + OPEN_LIBRARY_REST_MS;
        break;
      }
    }
  }
  if (!response?.ok) {
    noteUnreachable();
    return [];
  }

  noteAnswered();
  try {
    const body = (await response.json()) as OpenLibrarySearchResponse;
    return body.docs.slice(0, MAX_RESULTS).map((doc) => toOpenLibraryCandidate(doc, targetLang));
  } catch (err) {
    logger.warn({ err }, 'Open Library response was not valid JSON');
    return [];
  }
}

async function fetchOpenLibraryDescription(externalId: string): Promise<string | null> {
  const url = `${OPEN_LIBRARY_WORKS_URL}/${encodeURIComponent(externalId)}.json`;

  let response: globalThis.Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    logger.warn({ err }, 'Open Library work-detail request failed');
    return null;
  }

  if (!response.ok) return null;

  try {
    const body = (await response.json()) as OpenLibraryWorkDetail;
    if (!body.description) return null;
    return typeof body.description === 'string' ? body.description : body.description.value;
  } catch (err) {
    logger.warn({ err }, 'Open Library work-detail response was not valid JSON');
    return null;
  }
}

// -----------------------------------------------------------------------------
// Tier 3: Inventaire.io (Zero-config fallback & rich entity data)
// -----------------------------------------------------------------------------

interface InventaireSearchResult {
  id: string;
  uri: string;
  label: string;
  description?: string;
  image?: string;
}

interface InventaireSearchResponse {
  results?: InventaireSearchResult[];
}

function toInventaireCandidate(item: InventaireSearchResult): MetadataCandidate {
  let authors: string[] = [];
  let firstPublishYear: number | null = null;

  if (item.description) {
    const byMatch = item.description.match(/by\s+([^,;]+)$/i) ?? item.description.match(/by\s+([^,;]+)/i);
    const authorMatch = byMatch?.[1]?.trim();
    if (authorMatch) {
      authors = [authorMatch];
    }
    const yearMatch = item.description.match(/\b(1[89]\d\d|20\d\d)\b/);
    if (yearMatch && yearMatch[1]) {
      firstPublishYear = parseInt(yearMatch[1], 10);
    }
  }

  let coverImageUrl: string | null = null;
  if (item.image) {
    coverImageUrl = item.image.startsWith('http') ? item.image : `https://inventaire.io${item.image}`;
  }

  return {
    externalSource: 'inventaire',
    externalId: item.uri ? item.uri.replace(/^wd:/, '') : item.id,
    title: item.label,
    authors,
    coverImageUrl,
    firstPublishYear,
    description: item.description ?? null,
  };
}

async function searchInventaire(query: string): Promise<MetadataCandidate[]> {
  const url = `https://inventaire.io/api/search?types=works&search=${encodeURIComponent(query)}&limit=${MAX_RESULTS}`;

  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn({ err }, 'Inventaire search request failed');
    return [];
  }

  if (!response.ok) {
    logger.warn({ status: response.status }, 'Inventaire returned a non-2xx response');
    return [];
  }

  noteAnswered();
  try {
    const body = (await response.json()) as InventaireSearchResponse;
    if (!body.results || !Array.isArray(body.results)) return [];
    return body.results.slice(0, MAX_RESULTS).map(toInventaireCandidate);
  } catch (err) {
    logger.warn({ err }, 'Inventaire response was not valid JSON');
    return [];
  }
}

async function fetchInventaireDescription(externalId: string): Promise<string | null> {
  const uri = externalId.startsWith('wd:') ? externalId : `wd:${externalId}`;
  const url = `https://inventaire.io/api/entities?action=by-uris&uris=${encodeURIComponent(uri)}`;

  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn({ err }, 'Inventaire entity-detail request failed');
    return null;
  }

  if (!response.ok) return null;

  try {
    const body = (await response.json()) as {
      entities?: Record<string, { descriptions?: Record<string, string> | string }>;
    };
    const entity = body.entities?.[uri];
    if (!entity?.descriptions) return null;
    if (typeof entity.descriptions === 'string') return entity.descriptions;
    return entity.descriptions.en ?? Object.values(entity.descriptions)[0] ?? null;
  } catch (err) {
    logger.warn({ err }, 'Inventaire entity-detail response was not valid JSON');
    return null;
  }
}

function detectScriptLanguage(text: string): string {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta'; // Tamil
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Hindi / Devanagari
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te'; // Telugu
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml'; // Malayalam
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn'; // Kannada
  if (/[\u0980-\u09FF]/.test(text)) return 'bn'; // Bengali
  if (/[\u0600-\u06FF]/.test(text)) return 'ar'; // Arabic / Urdu
  if (/[\u0400-\u04FF]/.test(text)) return 'ru'; // Cyrillic
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh'; // Chinese
  if (/[\u3040-\u30FF]/.test(text)) return 'ja'; // Japanese
  return 'en';
}
function isInventaireCandidateRelevant(candidate: MetadataCandidate, query: string): boolean {
  const desc = (candidate.description ?? '').toLowerCase();
  if (
    desc.includes('inventory of') ||
    desc.includes('museum') ||
    desc.includes('painting') ||
    desc.includes('sculpture') ||
    desc.includes('film') ||
    desc.includes('movie') ||
    desc.includes('administrative')
  ) {
    return false;
  }

  const queryTokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  if (queryTokens.length === 0) return true;

  const targetText = `${candidate.title} ${candidate.description ?? ''} ${candidate.authors.join(' ')}`.toLowerCase();

  const matchCount = queryTokens.filter((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    return regex.test(targetText);
  }).length;

  if (queryTokens.length >= 2) {
    return matchCount >= Math.min(2, queryTokens.length);
  }
  return matchCount > 0;
}

// -----------------------------------------------------------------------------
// Tier 3: Wikipedia Books API (Robust multi-language & Romanized Indic literature)
// -----------------------------------------------------------------------------

interface WikipediaSearchItem {
  title: string;
  snippet?: string;
  pageid: number;
}

interface WikipediaSummary {
  title: string;
  titles?: {
    canonical?: string;
    normalized?: string;
  };
  description?: string;
  extract?: string;
  thumbnail?: {
    source: string;
  };
  originalimage?: {
    source: string;
  };
}

function extractTamilAuthor(text: string): string | null {
  const m1 = text.match(/(?:கவிஞர்\s+)?([^\s,;]+(?:\s+[^\s,;]+)?)\s+(?:எழுதிய|இயற்றிய|படைத்த)/u);
  if (m1 && m1[1]) return m1[1].replace(/^[,\s]+|[,\s]+$/g, '');
  const m2 = text.match(/(?:கவிஞர்\s+)?([^\s,;]+?)(?:வின்\s+(?:நாவல்|புதினம்|நூல்|படைப்பு))/u);
  if (m2 && m2[1]) return m2[1].replace(/^[,\s]+|[,\s]+$/g, '');
  return null;
}

async function searchWikipediaBooks(query: string): Promise<MetadataCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const lang = detectScriptLanguage(trimmed);
  const targetLangs = lang === 'en' ? ['ta', 'en', 'hi'] : [lang, 'en'];
  const candidates: MetadataCandidate[] = [];
  const seenTitles = new Set<string>();

  for (const l of targetLangs) {
    try {
      const sUrl = `https://${l}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        trimmed,
      )}&srlimit=4&format=json`;
      const sRes = await fetch(sUrl, {
        headers: { 'User-Agent': APP_USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!sRes.ok) continue;
      const sData = (await sRes.json()) as { query?: { search?: WikipediaSearchItem[] } };
      const hits = sData.query?.search || [];

      for (const hit of hits) {
        const cleanSnippet = (hit.snippet || '').replace(/<[^>]+>/g, ' ');
        const snippetLower = cleanSnippet.toLowerCase();
        const titleLower = hit.title.toLowerCase();

        // 1. Immediately disqualify non-book media from title and snippet
        const isDisqualified =
          titleLower.includes('திரைப்படம்') ||
          titleLower.includes('(film)') ||
          titleLower.includes('(movie)') ||
          titleLower.includes('(soundtrack)') ||
          titleLower.includes('(album)') ||
          titleLower.includes('(season') ||
          titleLower.includes('(tv series)') ||
          titleLower.includes('(discography)') ||
          snippetLower.includes('திரைப்படம்') ||
          snippetLower.includes('film directed by') ||
          snippetLower.includes('action drama film') ||
          snippetLower.includes('television') ||
          snippetLower.includes('tv series') ||
          snippetLower.includes('discography') ||
          snippetLower.includes('soundtrack') ||
          snippetLower.includes('actress') ||
          snippetLower.includes('politician');

        if (isDisqualified) continue;

        const sumUrl = `https://${l}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`;
        const sumRes = await fetch(sumUrl, {
          headers: { 'User-Agent': APP_USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!sumRes.ok) continue;
        const sum = (await sumRes.json()) as WikipediaSummary;

        const sumDesc = (sum.description || '').toLowerCase();
        const sumExtract = (sum.extract || '').toLowerCase();

        // 2. Disqualify based on summary description & extract
        const isDescDisqualified =
          sumDesc.includes('திரைப்படம்') ||
          sumDesc.includes('film') ||
          sumDesc.includes('movie') ||
          sumDesc.includes('actress') ||
          sumDesc.includes('actor') ||
          sumDesc.includes('singer') ||
          sumDesc.includes('album') ||
          sumDesc.includes('discography') ||
          sumDesc.includes('soundtrack') ||
          sumDesc.includes('television') ||
          sumDesc.includes('tv series') ||
          sumDesc.includes('season') ||
          sumDesc.includes('politician') ||
          sumDesc.includes('village') ||
          sumDesc.includes('district') ||
          sumExtract.includes('திரைப்படம் ஆகும்') ||
          sumExtract.includes('திரைக்கு வெளிவந்த') ||
          sumExtract.includes('film directed by') ||
          sumExtract.includes('is an indian actress') ||
          sumExtract.includes('is an indian actor') ||
          sumExtract.startsWith('is a film') ||
          sumExtract.startsWith('is a 20') && sumExtract.includes('film');

        if (isDescDisqualified) continue;

        // 3. Must be positively identified as a book, novel, or literary work
        const isConfirmedBook =
          sumDesc.includes('நாவல்') ||
          sumDesc.includes('புதினம்') ||
          sumDesc.includes('நூல்') ||
          sumDesc.includes('புத்தகம்') ||
          sumDesc.includes('novel') ||
          sumDesc.includes('book') ||
          sumDesc.includes('उपन्यास') ||
          sumDesc.includes('literary work') ||
          sumDesc.includes('written work') ||
          sumDesc.includes('poetry collection') ||
          sumExtract.includes('எழுதிய நாவல்') ||
          sumExtract.includes('எழுதிய புதினம்') ||
          sumExtract.includes('எழுதிய நூல்') ||
          sumExtract.includes('எழுதிய புத்தகம்') ||
          sumExtract.includes('is a novel') ||
          sumExtract.includes('is a book') ||
          sumExtract.includes('historical fiction novel') ||
          sumExtract.includes('written by');

        if (!isConfirmedBook) continue;

        const canonical = sum.titles?.canonical || sum.title;
        if (seenTitles.has(canonical.toLowerCase())) continue;
        seenTitles.add(canonical.toLowerCase());

        let author: string | null = null;
        if (l === 'ta') {
          author =
            extractTamilAuthor(sum.description || '') || extractTamilAuthor(sum.extract || '');
        } else {
          const byM =
            (sum.description || '').match(/by\s+([^,.(]+)/i) ||
            (sum.extract || '').match(/(?:novel|book|work)\s+by\s+([^,.(]+)/i);
          if (byM && byM[1]) author = byM[1].trim();
        }

        let firstPublishYear: number | null = null;
        const yearM = (sum.extract || '').match(/\b(1[89]\d\d|20\d\d)\b/);
        if (yearM && yearM[1]) {
          const parsed = parseInt(yearM[1], 10);
          if (!Number.isNaN(parsed)) firstPublishYear = parsed;
        }

        let displayTitle = sum.title;
        const romanMatch = cleanSnippet.match(/\(([A-Za-z\s'-]{3,35})\)/);
        if (romanMatch && romanMatch[1]) {
          const romanClean = romanMatch[1].replace(/\s+/g, ' ').trim();
          if (romanClean.length >= 3 && !displayTitle.toLowerCase().includes(romanClean.toLowerCase())) {
            displayTitle = `${sum.title} (${romanClean})`;
          }
        }

        const rawCover = sum.thumbnail?.source || sum.originalimage?.source || null;
        const coverImageUrl = rawCover ? (rawCover.split('?')[0] ?? null) : null;

        candidates.push({
          externalSource: 'wikipedia',
          externalId: `${l}:${canonical}`,
          title: displayTitle,
          authors: author ? [author] : [],
          coverImageUrl,
          firstPublishYear,
          description: sum.extract || sum.description || null,
        });
      }

      if (candidates.length >= 3) break;
    } catch (err) {
      logger.warn({ err, lang: l }, 'Wikipedia search failed for language');
    }
  }

  return candidates;
}

async function fetchWikipediaDescription(externalId: string): Promise<string | null> {
  const colonIndex = externalId.indexOf(':');
  const lang = colonIndex > 0 ? externalId.slice(0, colonIndex) : 'en';
  const pageTitle = colonIndex > 0 ? externalId.slice(colonIndex + 1) : externalId;

  const url = `https://${encodeURIComponent(lang)}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as WikipediaSummary;
    return body.extract || body.description || null;
  } catch (err) {
    logger.warn({ err }, 'Wikipedia page-detail request failed');
    return null;
  }
}

// -----------------------------------------------------------------------------
// Public Orchestration & Discovery APIs (ARCHITECTURE.md §11)
// -----------------------------------------------------------------------------



async function searchUniverseWorks(query: string): Promise<MetadataCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const lang = detectScriptLanguage(trimmed);

  try {
    const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(trimmed)}&language=${lang}&type=item&format=json`;
    const sRes = await fetch(sUrl, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!sRes.ok) return [];
    const sData = (await sRes.json()) as { search?: { id: string; label: string; description?: string }[] };
    // Only a universe the reader actually named ("grishaverse", "camp half-blood chronicles"):
    // a search for the novel "Tomorrow, and Tomorrow, and Tomorrow" once matched a series called
    // "Tomorrow and Tomorrow" and returned its books instead.
    const wanted = titleKey(trimmed);
    const universeEntity = (sData.search || []).find((item) => {
      const desc = (item.description || '').toLowerCase();
      const label = titleKey(item.label || '');
      if (!(label === wanted || label.startsWith(`${wanted} `))) return false;
      return (
        desc.includes('universe') ||
        desc.includes('franchise') ||
        desc.includes('book series') ||
        desc.includes('novel cycle') ||
        desc.includes('series of fantasy') ||
        desc.includes('series of novels')
      );
    });

    if (!universeEntity) return [];

    const sparql = `
SELECT DISTINCT ?item ?itemLabel ?authorLabel ?pubDate ?desc ?olId ?image WHERE {
  {
    wd:${universeEntity.id} wdt:P1445 ?item .
  } UNION {
    wd:${universeEntity.id} wdt:P527 ?item .
  } UNION {
    ?item wdt:P179 wd:${universeEntity.id} .
  }
  OPTIONAL { ?item wdt:P648 ?olId . }
  OPTIONAL { ?item wdt:P18 ?image . }
  OPTIONAL { ?item wdt:P50 ?author . }
  OPTIONAL { ?item wdt:P577 ?pubDate . }
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "${lang}" || LANG(?desc) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang},en,[AUTO_LANGUAGE]". }
} LIMIT 25
`;
    const qUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const qRes = await fetch(qUrl, {
      headers: {
        'User-Agent': APP_USER_AGENT,
        Accept: 'application/sparql-results+json',
      },
      signal: AbortSignal.timeout(SPARQL_TIMEOUT_MS),
    });
    if (!qRes.ok) return [];
    const qData = (await qRes.json()) as {
      results: {
        bindings: {
          item: { value: string };
          itemLabel: { value: string };
          authorLabel?: { value: string };
          pubDate?: { value: string };
          desc?: { value: string };
          olId?: { value: string };
          image?: { value: string };
        }[];
      };
    };

    const candidates: MetadataCandidate[] = [];
    const seen = new Set<string>();

    for (const b of qData.results.bindings) {
      const title = b.itemLabel.value;
      const desc = b.desc?.value ?? '';
      const isTvOrFilm =
        desc.toLowerCase().includes('television') ||
        desc.toLowerCase().includes('film') ||
        desc.toLowerCase().includes('tv series');
      if (isTvOrFilm) continue;
      if (seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());

      const externalId = b.item.value.split('/').pop() ?? title;
      let coverImageUrl: string | null = null;
      if (b.olId?.value) {
        coverImageUrl = `https://covers.openlibrary.org/b/olid/${b.olId.value}-M.jpg`;
      } else if (b.image?.value) {
        coverImageUrl = b.image.value.replace(/^http:/, 'https:');
      }

      let firstPublishYear: number | null = null;
      if (b.pubDate?.value) {
        const parsed = parseInt(b.pubDate.value.slice(0, 4), 10);
        if (!Number.isNaN(parsed)) firstPublishYear = parsed;
      }

      candidates.push({
        externalSource: 'inventaire',
        externalId,
        title,
        authors: b.authorLabel?.value ? [b.authorLabel.value] : [],
        coverImageUrl,
        firstPublishYear,
        description: desc || null,
        seriesName: universeEntity.label,
      });
    }

    return candidates;
  } catch (err) {
    logger.warn({ err }, 'Wikidata universe works search failed');
    return [];
  }
}

// Discovers related works in the same series, franchise, or fictional universe
// for a given book title, with full multi-language script support.
export async function discoverRelatedBooks(
  title: string,
  author?: string,
): Promise<RelatedDiscoveryResult | null> {
  if (!platform().catalogue) return null;
  const cleanTitle = title.replace(/[^\p{L}\p{N}\s'-]/gu, '').trim();
  if (!cleanTitle) return null;
  const lang = detectScriptLanguage(cleanTitle);

  try {
    // 1. Resolve target entity via Wikidata search API for fast, indexed entity lookup
    let qid: string | null = null;
    let targetSeriesName: string | null = null;

    try {
      const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
        cleanTitle,
      )}&language=${lang}&format=json&limit=5`;
      const sRes = await fetch(sUrl, {
        headers: { 'User-Agent': APP_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (sRes.ok) {
        const sData = (await sRes.json()) as {
          search?: { id: string; label: string; description?: string }[];
        };
        const items = sData.search || [];
        const bookEntity =
          items.find((it) => {
            const d = (it.description || '').toLowerCase();
            return (
              d.includes('novel') ||
              d.includes('book') ||
              d.includes('duology') ||
              d.includes('trilogy') ||
              d.includes('fantasy') ||
              d.includes('series')
            );
          }) || items[0];

        if (bookEntity) {
          qid = bookEntity.id;
          targetSeriesName = bookEntity.label;
        }
      }
    } catch {
      // Fall back to title matching below
    }

    const escapedTitle = cleanTitle.replace(/"/g, '\\"');
    const sparql = qid
      ? `
SELECT DISTINCT ?item ?itemLabel ?seriesLabel ?universeLabel ?olId ?image ?pubDate ?authorLabel ?desc WHERE {
  wd:${qid} (wdt:P179|wdt:P1445|^wdt:P1445) ?container .
  {
    ?item (wdt:P179|wdt:P1445|^wdt:P1445) ?container .
  } UNION {
    ?container wdt:P527 ?item .
  } UNION {
    wd:${qid} (wdt:P155|wdt:P156) ?item .
  }
  OPTIONAL { ?item wdt:P648 ?olId . }
  OPTIONAL { ?item wdt:P18 ?image . }
  OPTIONAL { ?item wdt:P577 ?pubDate . }
  OPTIONAL { ?item wdt:P50 ?author . }
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "${lang}" || LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P179 ?series . ?series rdfs:label ?seriesLabel . FILTER(LANG(?seriesLabel) = "${lang}" || LANG(?seriesLabel) = "en") }
  OPTIONAL { ?container rdfs:label ?universeLabel . FILTER(LANG(?universeLabel) = "${lang}" || LANG(?universeLabel) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang},en,[AUTO_LANGUAGE]". }
} LIMIT 30
`
      : `
SELECT DISTINCT ?item ?itemLabel ?seriesLabel ?universeLabel ?olId ?image ?pubDate ?authorLabel ?desc WHERE {
  VALUES ?targetTitle { "${escapedTitle}" "${escapedTitle}"@${lang} "${escapedTitle}"@en }
  ?target rdfs:label ?targetTitle .
  {
    ?target wdt:P179 ?series .
    ?item wdt:P179 ?series .
  } UNION {
    ?target wdt:P179 ?series .
    ?series wdt:P527 ?item .
  } UNION {
    ?universe wdt:P1445 ?target .
    ?universe wdt:P1445 ?item .
  } UNION {
    ?target (wdt:P155|wdt:P156) ?item .
  }
  OPTIONAL { ?item wdt:P648 ?olId . }
  OPTIONAL { ?item wdt:P18 ?image . }
  OPTIONAL { ?item wdt:P577 ?pubDate . }
  OPTIONAL { ?item wdt:P50 ?author . }
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "${lang}" || LANG(?desc) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang},en,[AUTO_LANGUAGE]". }
} LIMIT 30
`;

    const qUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const qRes = await fetch(qUrl, {
      headers: {
        'User-Agent': APP_USER_AGENT,
        Accept: 'application/sparql-results+json',
      },
      signal: AbortSignal.timeout(SPARQL_TIMEOUT_MS),
    });

    if (!qRes.ok) return null;
    const qData = (await qRes.json()) as {
      results: {
        bindings: {
          item: { value: string };
          itemLabel: { value: string };
          seriesLabel?: { value: string };
          universeLabel?: { value: string };
          olId?: { value: string };
          image?: { value: string };
          pubDate?: { value: string };
          authorLabel?: { value: string };
          desc?: { value: string };
        }[];
      };
    };

    let discoveredSeriesName: string | null = targetSeriesName;
    // What the siblings say their series is: better than the book's own label, which is only a fallback.
    const seriesVotes = new Map<string, number>();
    const books: RelatedBook[] = [];
    const seen = new Set<string>();
    const lowerCurrentTitle = title.toLowerCase().trim();

    for (const b of qData.results.bindings) {
      const bookTitle = b.itemLabel.value;
      if (bookTitle.toLowerCase().trim() === lowerCurrentTitle) continue;
      const desc = b.desc?.value ?? '';
      const isTvOrFilm =
        desc.toLowerCase().includes('television') ||
        desc.toLowerCase().includes('film') ||
        desc.toLowerCase().includes('tv series');
      if (isTvOrFilm) continue;

      if (!discoveredSeriesName) {
        discoveredSeriesName = b.seriesLabel?.value || b.universeLabel?.value || null;
      }
      const label = b.seriesLabel?.value || b.universeLabel?.value;
      if (label) seriesVotes.set(label, (seriesVotes.get(label) ?? 0) + 1);

      if (seen.has(bookTitle.toLowerCase())) continue;
      seen.add(bookTitle.toLowerCase());

      const externalId = b.item.value.split('/').pop() ?? null;
      let coverImageUrl: string | null = null;
      if (b.olId?.value) {
        coverImageUrl = `https://covers.openlibrary.org/b/olid/${b.olId.value}-M.jpg`;
      } else if (b.image?.value) {
        coverImageUrl = b.image.value.replace(/^http:/, 'https:');
      }

      books.push({
        title: bookTitle,
        authors: b.authorLabel?.value ? [b.authorLabel.value] : author ? [author] : [],
        coverImageUrl,
        description: desc || null,
        externalSource: 'inventaire',
        externalId,
        firstPublishYear: b.pubDate?.value ? parseInt(b.pubDate.value.slice(0, 4), 10) || null : null,
      });
    }
    // Reading order: oldest first, those with no date after.
    books.sort((x, y) => (x.firstPublishYear ?? 9999) - (y.firstPublishYear ?? 9999));

    if (!discoveredSeriesName && books.length === 0) return null;

    return {
      seriesName: pickSeriesName(seriesVotes, title) || discoveredSeriesName || title,
      books,
    };
  } catch (err) {
    logger.warn({ err }, 'Failed to discover related books via SPARQL');
    return null;
  }
}

/**
 * The series the siblings agree on. Of the labels they carry, one that shares a word with the book's own title
 * ("Harry Potter" for "Harry Potter and the Philosopher's Stone") is the series; otherwise the most common one.
 * One stray sibling from a spin-off ("Fantastic Beasts") does not name the series.
 */
export function pickSeriesName(votes: Map<string, number>, title: string): string | null {
  if (votes.size === 0) return null;
  const words = new Set(titleKey(title).split(' ').filter((w) => w.length >= 4));
  const entries = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const sharing = entries.find(([label]) => titleKey(label).split(' ').some((w) => words.has(w)));
  return (sharing ?? entries[0])![0];
}

async function searchWikidataBooks(query: string): Promise<MetadataCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const lang = detectScriptLanguage(trimmed);

  try {
    const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(trimmed)}&language=${lang}&type=item&format=json`;
    const sRes = await fetch(sUrl, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!sRes.ok) return [];
    const sData = (await sRes.json()) as {
      search?: { id: string; label: string; description?: string }[];
    };
    noteAnswered();
    if (!sData.search || sData.search.length === 0) return [];

    const candidates: MetadataCandidate[] = [];
    for (const item of sData.search.slice(0, 10)) {
      const desc = (item.description || '').toLowerCase();
      if (
        desc.includes('film') ||
        desc.includes('television') ||
        desc.includes('tv series') ||
        desc.includes('disambiguation')
      ) {
        continue;
      }

      let authors: string[] = [];
      let firstPublishYear: number | null = null;
      if (item.description) {
        const byMatch =
          item.description.match(/by\s+([^,;]+)$/i) ?? item.description.match(/by\s+([^,;]+)/i);
        if (byMatch && byMatch[1]) {
          authors = [byMatch[1].trim()];
        }
        const yearMatch = item.description.match(/\b(1[89]\d\d|20\d\d)\b/);
        if (yearMatch && yearMatch[1]) {
          firstPublishYear = parseInt(yearMatch[1], 10);
        }
      }

      candidates.push({
        externalSource: 'inventaire',
        externalId: item.id,
        title: item.label,
        authors,
        coverImageUrl: null,
        firstPublishYear,
        description: item.description ?? null,
      });
    }

    return candidates;
  } catch (err) {
    logger.warn({ err }, 'Wikidata books fallback search failed');
    return [];
  }
}

// Covers are a nicety on a search result and are filled in again when the book is added, so a search does not
// wait on the cover lookups for more than a moment.
const COVER_ENRICH_BUDGET_MS = 900;

async function enrichMissingCovers(candidates: MetadataCandidate[]): Promise<MetadataCandidate[]> {
  return Promise.race([
    enrichMissingCoversUnbounded(candidates),
    new Promise<MetadataCandidate[]>((resolve) => setTimeout(() => resolve(candidates), COVER_ENRICH_BUDGET_MS)),
  ]);
}

async function enrichMissingCoversUnbounded(candidates: MetadataCandidate[]): Promise<MetadataCandidate[]> {
  const needsCover = candidates.some((c) => !c.coverImageUrl);
  if (!needsCover) return candidates;

  return Promise.all(
    candidates.map(async (candidate) => {
      if (candidate.coverImageUrl) return candidate;

      const titleTerms = [candidate.title];
      const noSpaces = candidate.title.replace(/\s+/g, '');
      if (noSpaces !== candidate.title) {
        titleTerms.push(noSpaces);
      }

      // Step 1: Open Library cover search
      for (const term of titleTerms) {
        try {
          const olUrl = `${OPEN_LIBRARY_SEARCH_URL}?q=${encodeURIComponent(term)}&limit=3&fields=cover_i,cover_edition_key,isbn`;
          const res = await fetch(olUrl, { signal: AbortSignal.timeout(2500) });
          if (res.ok) {
            const data = (await res.json()) as OpenLibrarySearchResponse;
            if (data.docs && Array.isArray(data.docs)) {
              for (const doc of data.docs) {
                let cover: string | null = null;
                if (doc.cover_i) cover = `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`;
                else if (doc.cover_edition_key) cover = `https://covers.openlibrary.org/b/olid/${doc.cover_edition_key}-M.jpg`;
                else if (doc.isbn && doc.isbn[0]) cover = `https://covers.openlibrary.org/b/isbn/${doc.isbn[0]}-M.jpg`;
                if (cover) {
                  return { ...candidate, coverImageUrl: cover };
                }
              }
            }
          }
        } catch {
          // Continue to next term
        }
      }

      // Step 2: Wikipedia Summary cover search (checking Tamil and English Wikipedia APIs)
      for (const wikiLang of ['ta', 'en']) {
        try {
          const wikiSearchUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(candidate.title)}&format=json&origin=*`;
          const sRes = await fetch(wikiSearchUrl, { signal: AbortSignal.timeout(2500) });
          if (sRes.ok) {
            const sData = (await sRes.json()) as { query?: { search?: { title: string }[] } };
            const pageTitle = sData.query?.search?.[0]?.title;
            if (pageTitle) {
              const sumUrl = `https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`;
              const sumRes = await fetch(sumUrl, { signal: AbortSignal.timeout(2500) });
              if (sumRes.ok) {
                const sumData = (await sumRes.json()) as { thumbnail?: { source: string }; originalimage?: { source: string } };
                const wikiCover = sumData.thumbnail?.source || sumData.originalimage?.source || null;
                if (wikiCover) {
                  const cleanedCover: string | null = wikiCover.split('?')[0] || null;
                  return { ...candidate, coverImageUrl: cleanedCover };
                }
              }
            }
          }
        } catch {
          // Continue to next Wikipedia language
        }
      }

      return candidate;
    })
  );
}

/**
 * Wikipedia, Inventaire (checked for relevance) and Wikidata, asked together: the first with something is used.
 * They are the answer for a book Open Library did not know, and for most books in Tamil and other non-Latin scripts.
 */
async function searchFallbackCatalogues(trimmed: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const asReaderLanguage = (c: MetadataCandidate): MetadataCandidate => ({
    ...c,
    language: targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : c.language || 'English',
  });
  const fallbacks = await Promise.all([
    withinMs(
      searchWikipediaBooks(trimmed).catch((err) => {
        logger.warn({ err }, 'Wikipedia books search failed');
        return [] as MetadataCandidate[];
      }),
      FALLBACK_BUDGET_MS,
      [],
    ),
    withinMs(
      searchInventaire(trimmed)
        .then((found) => found.filter((c) => isInventaireCandidateRelevant(c, trimmed)))
        .catch((err) => {
          logger.warn({ err }, 'Inventaire search failed');
          return [] as MetadataCandidate[];
        }),
      FALLBACK_BUDGET_MS,
      [],
    ),
    withinMs(
      searchWikidataBooks(trimmed).catch((err) => {
        logger.warn({ err }, 'Wikidata fallback search failed');
        return [] as MetadataCandidate[];
      }),
      FALLBACK_BUDGET_MS,
      [],
    ),
  ]);
  for (const found of fallbacks) {
    if (found.length > 0) return enrichMissingCovers(found.map(asReaderLanguage));
  }
  return [];
}

// Called once per explicit user search (ARCHITECTURE.md §11) — never on
// every page load. Uses a multi-tier waterfall:
// Tier 0: Fictional universe / franchise expansion (e.g. "grishaverse" -> all books).
// Tier 1 (optional): Google Books (if GOOGLE_BOOKS_API_KEY is configured).
// Tier 2 (default): Enhanced Open Library (with multiple cover fallbacks and Unicode support).
// Tier 3 (zero-config fallback): Inventaire.io (if Open Library is down, times out, or returns 0 results).
// Tier 4 (multi-language fallback): Direct Wikidata search (for Tamil and non-Latin scripts).
// On any upstream failure, degrades to an empty result list rather than a 500 (T-013a).
async function translateQuery(query: string, targetLang?: string): Promise<string | null> {
  if (!query || !targetLang || targetLang === 'all' || targetLang === 'en') return null;
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query)}&langpair=en|${encodeURIComponent(targetLang)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { responseData?: { translatedText?: string } };
    const translated = data.responseData?.translatedText?.trim();
    if (
      translated &&
      translated.toLowerCase() !== query.toLowerCase() &&
      !translated.toUpperCase().includes('MYMEMORY') &&
      !translated.includes('INVALID TARGET LANGUAGE')
    ) {
      return translated;
    }
    return null;
  } catch (err) {
    logger.warn({ err }, 'Query translation attempt failed');
    return null;
  }
}

// How long each optional lookup may hold a search up. A search that finds nothing used to wait on every one of them
// in turn; now none holds it past these.
const UNIVERSE_BUDGET_MS = 3_500;
const UNIVERSE_GRACE_MS = 1_500;
const FALLBACK_BUDGET_MS = 4_500;

function withinMs<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

/** `lean`: a second try at a mistyped query asks only the main catalogue; the franchise and fallback catalogues already had their turn. */
async function executeWaterfallSearch(trimmed: string, targetLang?: string, lean = false): Promise<MetadataCandidate[]> {
  // With no paid provider configured, Open Library is the answer for almost every search, so it
  // starts now, alongside the franchise check below, instead of waiting for it (a search was
  // spending several seconds on that check before Open Library was even asked).
  const openLibraryEarly = searchOpenLibrary(trimmed, targetLang).then(
    (candidates) => ({ candidates }),
    (err: unknown) => ({ err }),
  );

  // Hardcover too: asked after the others had answered, it added its own second or two on top.
  const hardcoverEarly = env.HARDCOVER_API_KEY
    ? searchHardcover(trimmed, env.HARDCOVER_API_KEY, targetLang).catch((err) => {
        logger.warn({ err }, 'Hardcover search failed; falling back to Open Library');
        return [] as MetadataCandidate[];
      })
    : null;

  // Tier 0: Universe / franchise check (e.g. "grishaverse", "camp half-blood", etc.)
  try {
    // The franchise check gets a moment past Open Library's answer, not a wait of its own on top of it.
    const universeCandidates = lean
      ? []
      : await Promise.race([
          withinMs(searchUniverseWorks(trimmed), UNIVERSE_BUDGET_MS, []),
          openLibraryEarly.then(() => new Promise<MetadataCandidate[]>((resolve) => setTimeout(() => resolve([]), UNIVERSE_GRACE_MS))),
        ]);
    if (universeCandidates.length >= 3) {
      const mapped = universeCandidates.map((c) => ({
        ...c,
        language: targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : c.language || 'English',
        originalLanguage: c.originalLanguage ?? null,
      }));
      return enrichMissingCovers(mapped);
    }
  } catch (err) {
    logger.warn({ err }, 'Universe search check failed; continuing to standard waterfall');
  }

  // What the keyed catalogues found. Three or more is an answer; fewer is thin (a person's name gives one entry),
  // and Open Library is asked as well and the lists joined.
  let keyed: MetadataCandidate[] = [];
  // Counted in books, not records: three copies of one book are still a thin answer.
  const enough = (found: MetadataCandidate[]) => tidyResults(trimmed, found).length >= 3;

  // Tier 1: Google Books if an API key is configured
  if (env.GOOGLE_BOOKS_API_KEY && !googleBooksResting()) {
    try {
      // Google ranks long common-word titles poorly; Open Library's title search, run alongside,
      // usually has the exact book, and searchBookMetadata ranks the merged list by title.
      const scriptLang = detectScriptLanguage(trimmed);
      const [googleAnywhere, olByTitle, googleInScript] = await Promise.all([
        searchGoogleBooks(trimmed, env.GOOGLE_BOOKS_API_KEY, targetLang),
        searchOpenLibraryBy('title', trimmed, targetLang).catch(() => [] as MetadataCandidate[]),
        // A title in Tamil or another script: Google is also asked for books in that language only.
        scriptLang !== 'en' && !targetLang ? searchGoogleBooks(trimmed, env.GOOGLE_BOOKS_API_KEY, scriptLang).catch(() => [] as MetadataCandidate[]) : Promise.resolve([] as MetadataCandidate[]),
      ]);
      const seenGoogle = new Set<string>();
      const googleCandidates = [...googleInScript, ...googleAnywhere].filter((c) => (seenGoogle.has(c.externalId) ? false : (seenGoogle.add(c.externalId), true)));
      if (googleCandidates.length > 0) {
        const exactFromOl = olByTitle.filter((c) => titleKey(c.title) === titleKey(trimmed)).slice(0, 3);
        keyed = [...exactFromOl, ...googleCandidates];
        if (enough(keyed)) {
          // Google has no idea which "It" or "The Stand" people mean; Hardcover, already asked, counts readers. Wait a moment for it.
          const readerCounts = hardcoverEarly ? await withinMs(hardcoverEarly, HARDCOVER_GRACE_MS, [] as MetadataCandidate[]) : [];
          return enrichMissingCovers([...keyed, ...readerCounts]);
        }
      }
    } catch (err) {
      logger.warn({ err }, 'Google Books search failed; falling back to Hardcover');
    }
  }

  // Tier 2: Hardcover API if an API key is configured
  if (hardcoverEarly) {
    const hardcoverCandidates = await hardcoverEarly;
    if (hardcoverCandidates.length > 0) {
      keyed = [...keyed, ...hardcoverCandidates];
      if (enough(keyed)) return enrichMissingCovers(keyed);
    }
  }

  // Tier 3: Open Library (primary free, zero-config provider)
  try {
    const early = await openLibraryEarly;
    if ('err' in early) throw early.err;
    const olCandidates: MetadataCandidate[] = early.candidates;
    const found = [...keyed, ...olCandidates];
    // Something came back, but is any of it what was typed? (A typo makes the catalogue answer with look-alikes.)
    if (found.length > 0 && tidyResults(trimmed, rankByTitleMatch(trimmed, found, 'English')).length > 0) {
      return enrichMissingCovers(found);
    }
  } catch (err) {
    logger.warn({ err }, 'Open Library search failed; falling back to Wikipedia');
    if (keyed.length > 0) return enrichMissingCovers(keyed);
  }

  if (lean) return [];

  // Nothing at all from the main catalogue for several words usually means a typo it cannot forgive
  // ("left hand of darknes"): the rest of the title finds the book, and is far quicker than asking
  // every other catalogue first. What comes back is still judged against what was typed.
  const words = trimmed.split(/\s+/);
  if (words.length >= 3) {
    const shorter = words.slice(0, -1).join(' ');
    const near = await withinMs(searchOpenLibrary(shorter, targetLang).catch(() => [] as MetadataCandidate[]), 5_000, []);
    if (tidyResults(trimmed, rankByTitleMatch(trimmed, near, 'English')).length > 0) return enrichMissingCovers(near);
  }

  // Tiers 4-6 together. They are all fallbacks for a book Open Library did not know, and asking them one after
  // another cost up to four seconds each (a search for a book none of them had ran past ten). The first of
  // Wikipedia, Inventaire (checked for relevance) and Wikidata, in that order, that has something is used.
  return searchFallbackCatalogues(trimmed, targetLang);
}

// Called once per explicit user search (ARCHITECTURE.md §11) — never on
// every page load. Uses a multi-tier waterfall:
// Tier 0: Fictional universe / franchise expansion (e.g. "grishaverse" -> all books).
// Tier 1 (optional): Google Books (if GOOGLE_BOOKS_API_KEY is configured).
// Tier 2 (default): Enhanced Open Library (with multiple cover fallbacks and Unicode support).
// Tier 3 (zero-config fallback): Inventaire.io (if Open Library is down, times out, or returns 0 results).
// Tier 4 (multi-language fallback): Direct Wikidata search (for Tamil and non-Latin scripts).
// On any upstream failure, degrades to an empty result list rather than a 500 (T-013a).
// Catalogue searches take seconds (several providers plus cover lookups); the same search
// again within the hour -- retyping, going back, adding the book -- comes from Redis.
const SEARCH_CACHE_SECONDS = 3600;

/** Notes, for one search, that the main catalogue did not answer: finding nothing then proves nothing. */
const reach = new AsyncLocalStorage<{ failed: boolean; answered: boolean }>();
function noteUnreachable(): void {
  const current = reach.getStore();
  if (current) current.failed = true;
}
/** A catalogue that answered (even with nothing) means "no match" is true, not an outage. */
function noteAnswered(): void {
  const current = reach.getStore();
  if (current) current.answered = true;
}

/** The search box's version: an empty answer from catalogues that could not be reached is an error, not "no matches". */
export async function searchForReader(query: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const state = { failed: false, answered: false };
  const results = await reach.run(state, () => searchBookMetadata(query, targetLang));
  if (results.length === 0 && state.failed && !state.answered) {
    throw new AppError('CATALOGUE_UNAVAILABLE', 'The book catalogues are not answering. Try again in a minute, or add the book by hand.');
  }
  return results;
}

/** Searches already under way, so the same words typed twice (or by two keystrokes' retries) ask the catalogues once. */
const searchesUnderWay = new Map<string, Promise<MetadataCandidate[]>>();

export async function searchBookMetadata(query: string, targetLang?: string): Promise<MetadataCandidate[]> {
  // A dangling "by" (an author about to be typed) is not part of the title.
  const trimmed = query.trim().replace(/\s+by$/i, '').trim();
  // Nothing to look up in a stray symbol or two ("\"): not worth a round of catalogue calls.
  if (!/[\p{L}\p{N}]/u.test(trimmed)) return [];
  const underWayKey = `${targetLang ?? 'any'}:${trimmed.toLowerCase()}`;
  const running = searchesUnderWay.get(underWayKey);
  if (running) return running;
  const search = searchBookMetadataOnce(trimmed, targetLang);
  searchesUnderWay.set(underWayKey, search);
  const clear = () => void searchesUnderWay.delete(underWayKey);
  search.then(clear, clear);
  return search;
}

async function searchBookMetadataOnce(trimmed: string, targetLang?: string): Promise<MetadataCandidate[]> {
  if (!platform().catalogue) return [];
  // One or two typed letters name no book ("za" matched Polish titles): ask for more, except in a script where a word is short.
  if (!cleanIsbn(trimmed) && trimmed.replace(/[^\p{L}\p{N}]/gu, '').length < 3 && /^[\u0000-\u024F\s\p{P}\p{S}\p{N}]*$/u.test(trimmed)) return [];
  const cacheKey = `metadata:search:v20:${targetLang ?? 'any'}:${trimmed.toLowerCase()}`;
  const cached = await platform().cache.get(cacheKey).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached) as MetadataCandidate[];
    } catch {
      // fall through to a fresh search
    }
  }
  // Our own catalogue (T-175): a book the web search found earlier is answered without asking anyone.
  const local = !cleanIsbn(trimmed) ? await searchLocalCatalogue(trimmed) : { books: [] as MetadataCandidate[], enough: false };
  const held = local.books;
  if (local.enough) return held;
  // The reader waits at most SEARCH_DEADLINE_MS; a search still running after that finishes in the background and
  // fills the cache, so asking again is instant.
  // A title in Tamil or another non-Latin script is mostly known to Wikidata and Inventaire, not to the main
  // catalogues, which time out or answer with nothing: those are asked at the same time, not after the wait.
  const nonLatin = /[^\u0000-\u024F\s\p{P}\p{S}\p{N}]/u.test(trimmed);
  const alongside = nonLatin ? searchFallbackCatalogues(trimmed, targetLang).catch(() => [] as MetadataCandidate[]) : null;
  // The open web (T-174) is asked when the catalogues do not hold the book: at once for a title in another script,
  // after the catalogues for a Latin one that they answered badly.
  const mainSearch =
    !cleanIsbn(trimmed) && webSearchEnabled()
      ? searchWithWeb(trimmed, targetLang, nonLatin)
      : searchBookMetadataUncached(trimmed, targetLang);
  const answered = alongside
    ? withinMs(mainSearch, 6_000, null as MetadataCandidate[] | null).then(async (main) => (main && main.length > 0 ? main : alongside))
    : mainSearch;
  const work = answered.then(async (results) => {
    // Answers that came only from the fallback catalogues mean the main one was not answering: keep those briefly,
    // so a bad moment is not served back for an hour.
    const fromMainCatalogue = results.some((c) => ['open-library', 'google-books', 'hardcover', 'web'].includes(c.externalSource));
    if (results.length === 0 && held.length > 0) return held;
    if (results.length > 0) {
      void saveToCatalogue(results);
      // Tidied and joined with what our catalogue holds, so the reader sees one clean entry per book.
      const shown = cleanIsbn(trimmed) ? results : tidyCandidates(results, held);
      await platform().cache.set(cacheKey, JSON.stringify(shown), cleanIsbn(trimmed) ? 24 * 3600 : fromMainCatalogue ? SEARCH_CACHE_SECONDS : 90).catch(() => undefined);
      return shown;
    }
    return results;
  });
  work.catch((err) => logger.warn({ err }, 'Catalogue search failed'));
  const late = new Promise<MetadataCandidate[]>((resolve) =>
    setTimeout(() => {
      if (held.length > 0) resolve(held);
      else {
        noteUnreachable();
        resolve([]);
      }
    }, SEARCH_DEADLINE_MS).unref(),
  );
  return Promise.race([work, late]);
}

/** Web results first (they were checked against pages that name the book), then what the catalogues had. */
function webFirst(web: MetadataCandidate[], catalogue: MetadataCandidate[]): MetadataCandidate[] {
  const seen = new Set(web.map((c) => titleKey(c.title)));
  return [...web, ...catalogue.filter((c) => !seen.has(titleKey(c.title)))].slice(0, 12);
}

async function searchWithWeb(trimmed: string, targetLang: string | undefined, nonLatin: boolean): Promise<MetadataCandidate[]> {
  const catalogue = searchBookMetadataUncached(trimmed, targetLang).catch(() => [] as MetadataCandidate[]);
  if (nonLatin) {
    const [web, cat] = await Promise.all([searchBooksOnWeb(trimmed, targetLang), withinMs(catalogue, 6_000, [] as MetadataCandidate[])]);
    return web.length > 0 ? webFirst(web, cat) : cat;
  }
  // The catalogues get a few seconds; if they have not answered, or no result carries the typed words in its title,
  // the web is asked too (and the catalogues keep running meanwhile).
  const holdsIt = (found: MetadataCandidate[]) => found.some((c) => queryCoverage(trimmed, c.title, []) >= 0.8);
  const first = await withinMs(catalogue, 4_000, null as MetadataCandidate[] | null);
  if (first && holdsIt(first)) return first;
  const [web, cat] = await Promise.all([
    withinMs(searchBooksOnWeb(trimmed, targetLang), 7_000, [] as MetadataCandidate[]),
    first ?? withinMs(catalogue, 6_000, [] as MetadataCandidate[]),
  ]);
  // The catalogues got there in the end with the typed title: their ranking is the better one.
  if (holdsIt(cat)) return cat;
  return web.length > 0 ? webFirst(web, cat) : cat;
}

const SEARCH_DEADLINE_MS = 12_000;
/** How long a search that Google already answered waits for Hardcover's reader counts. */
const HARDCOVER_GRACE_MS = 1_500;

/**
 * A search for a person ("ursula le guin") should list her books, not the biographies and studies that carry her
 * name in their titles: when several results are by someone whose name holds every typed word, those come first,
 * in the catalogue's own order (its most-held books lead).
 */
export function authorsOwnBooksFirst<T extends { title: string; authors: string[] }>(query: string, ranked: T[]): T[] {
  const byThem = (c: T) => c.authors.some((a) => titleKey(a).split(' ').length >= 2 && queryCoverage(query, '', [a]) >= 1);
  // (An entry titled with the person's own name is the catalogue's author record, not a book.)
  const isTheirName = (c: T) => c.authors.some((a) => titleKey(a).replace(/\b[a-z]\b/g, '').replace(/\s+/g, ' ').trim() === titleKey(c.title).replace(/\b[a-z]\b/g, '').replace(/\s+/g, ' ').trim());
  const theirs = ranked.filter((c) => byThem(c) && !isTheirName(c));
  if (theirs.length < 3) return ranked;
  // Her own novels before the interviews, letters and studies that carry her name in the title.
  const carriesName = (c: T) => queryCoverage(query, c.title, []) >= 1;
  const own = [...theirs.filter((c) => !carriesName(c)), ...theirs.filter(carriesName)];
  // A book that is titled exactly what was typed ("Piranesi", the novel) comes before a painter's catalogues.
  const bare = (t: string) => titleKey(t).replace(/^(the|a|an) /, '');
  const titled = ranked.filter((c) => bare(c.title) === bare(query) && !isTheirName(c));
  const rest = [...own, ...ranked.filter((c) => !byThem(c))];
  return [...titled, ...rest.filter((c) => !titled.includes(c))];
}

/** The book with this ISBN. Its title can't be matched against digits, so the catalogues' answer is taken as it is. */
/** Open Library's own record of one edition (/isbn/<isbn>.json): it has books the search index does not list. */
async function searchOpenLibraryIsbn(isbn: string): Promise<MetadataCandidate[]> {
  if (Date.now() < openLibraryRestingUntil) return [];
  try {
    const response = await fetch(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (response.status === 404) {
      noteAnswered();
      return [];
    }
    if (!response.ok) return [];
    noteAnswered();
    const edition = (await response.json()) as {
      key?: string;
      title?: string;
      authors?: { key: string }[];
      works?: { key: string }[];
      number_of_pages?: number;
      publishers?: string[];
      publish_date?: string;
      covers?: number[];
    };
    if (!edition.title) return [];
    const names = await Promise.all(
      (edition.authors ?? []).slice(0, 2).map(async (a) => {
        try {
          const r = await fetch(`https://openlibrary.org${a.key}.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
          return r.ok ? (((await r.json()) as { name?: string }).name ?? null) : null;
        } catch {
          return null;
        }
      }),
    );
    const year = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(edition.publish_date ?? '')?.[1];
    const id = (edition.works?.[0]?.key ?? edition.key ?? '').replace('/works/', '').replace('/books/', '');
    if (!id) return [];
    return [
      {
        externalSource: 'open-library',
        externalId: id,
        title: edition.title,
        authors: names.filter((n): n is string => Boolean(n)),
        coverImageUrl: edition.covers?.[0] ? `https://covers.openlibrary.org/b/id/${edition.covers[0]}-M.jpg` : `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`,
        firstPublishYear: year ? Number(year) : null,
        pageCount: edition.number_of_pages && edition.number_of_pages > 0 ? edition.number_of_pages : null,
        publisher: edition.publishers?.[0] ?? null,
        language: 'English',
      },
    ];
  } catch (err) {
    logger.warn({ err }, 'Open Library ISBN lookup failed');
    return [];
  }
}

const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');

/**
 * Parses Google Books' older Atom feed. It answers without a key and outside the daily quota of the main API, so a
 * barcode still finds the book on a day Google has said "429". Undocumented: an empty answer is all that happens if it goes.
 */
export function parseGoogleBooksFeed(xml: string): MetadataCandidate[] {
  const out: MetadataCandidate[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    const all = (tag: string) => [...entry.matchAll(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'g'))].map((m) => xmlText(m[1]!.trim()));
    const id = all('dc:identifier').find((v) => /^[A-Za-z0-9_-]{8,16}$/.test(v) && !v.startsWith('ISBN:'));
    const title = all('dc:title')[0] ?? all('title')[0];
    if (!id || !title) continue;
    const pages = Number(/(\d+) pages/.exec(all('dc:format').join(' '))?.[1]);
    const year = Number(/^(\d{4})/.exec(all('dc:date')[0] ?? '')?.[1]);
    const thumb = /rel='http:\/\/schemas\.google\.com\/books\/2008\/thumbnail'[^>]*href='([^']+)'/.exec(entry)?.[1];
    const language = all('dc:language')[0];
    out.push({
      externalSource: 'google-books',
      externalId: id,
      title,
      authors: all('dc:creator'),
      coverImageUrl: thumb ? xmlText(thumb).replace(/^http:/, 'https:').replace('zoom=5', 'zoom=1') : null,
      firstPublishYear: Number.isFinite(year) && year > 0 ? year : null,
      pageCount: Number.isFinite(pages) && pages > 0 ? pages : null,
      publisher: all('dc:publisher')[0] ?? null,
      genres: cleanSubjects(all('dc:subject')),
      language: language ? normalizeLanguageName(language) : null,
    });
  }
  return out;
}

export async function searchGoogleBooksFeedByIsbn(isbn: string): Promise<MetadataCandidate[]> {
  try {
    const response = await fetch(`https://www.google.com/books/feeds/volumes?q=isbn:${encodeURIComponent(isbn)}&max-results=3`, {
      headers: { 'User-Agent': APP_USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    noteAnswered();
    return parseGoogleBooksFeed(await response.text());
  } catch (err) {
    logger.warn({ err }, 'Google Books feed lookup failed');
    return [];
  }
}

async function searchByIsbn(isbn: string): Promise<MetadataCandidate[]> {
  // Catalogues index one form of an ISBN or the other, so both are asked.
  const forms = isbnForms(isbn);
  const [hardcover, openLibraryIsbn, openLibrary, google] = await Promise.all([
    env.HARDCOVER_API_KEY ? searchHardcoverByIsbn(forms[0] ?? isbn, env.HARDCOVER_API_KEY).catch(() => []) : Promise.resolve([]),
    Promise.all(forms.map(searchOpenLibraryIsbn)).then((lists) => lists.flat()),
    Promise.all(forms.map((form) => searchOpenLibraryBy('q', `isbn:${form}`))).then((lists) => lists.flat()),
    env.GOOGLE_BOOKS_API_KEY
      ? Promise.all(forms.map((form) => searchGoogleBooks(`isbn:${form}`, env.GOOGLE_BOOKS_API_KEY!).catch(() => []))).then((lists) => lists.flat())
      : Promise.resolve([]),
  ]);
  // One book: the first catalogue that has it (Google first for what it holds in Tamil and other languages, with a cover).
  // The keyed Google search had nothing (a quota day, or no key): its older feed, asked for both forms.
  const feed = google.length > 0 ? [] : await Promise.all(forms.map(searchGoogleBooksFeedByIsbn)).then((lists) => lists.flat());
  const unique = (list: MetadataCandidate[]) => list.filter((c, at) => list.findIndex((o) => o.externalSource === c.externalSource && o.externalId === c.externalId) === at);
  const found = unique([hardcover, google, feed, openLibraryIsbn, openLibrary].find((list) => list.length > 0) ?? []);
  // The richest record the others add (pages, publisher) fills what the chosen one lacks.
  const first = found[0];
  if (!first) return [];
  const extras = [...hardcover, ...google, ...feed, ...openLibraryIsbn].filter((c) => c !== first);
  return [
    {
      ...first,
      pageCount: first.pageCount ?? extras.find((c) => c.pageCount)?.pageCount ?? null,
      publisher: first.publisher ?? extras.find((c) => c.publisher)?.publisher ?? null,
      coverImageUrl: first.coverImageUrl ?? extras.find((c) => c.coverImageUrl)?.coverImageUrl ?? null,
    },
    ...found.slice(1, 3),
  ];
}

/**
 * The books of one author, best known first: Open Library's author record, then that author's works by number of
 * editions. For a query that is a person ("kalki", "ursula le guin"); empty when no author record matches it fully.
 */
export async function searchAuthorWorks(name: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const query = name.trim();
  const words = query.split(/\s+/);
  if (words.length > 4 || !words.every((w) => /^\p{L}[\p{L}.'’-]*$/u.test(w)) || !words.some((w) => w.replace(/\./g, "").length >= 3) || /^(?:the|a|an|of|and)$/i.test(words[0]!) || Date.now() < openLibraryRestingUntil) return [];
  try {
    const found = await fetch(`https://openlibrary.org/search/authors.json?q=${encodeURIComponent(query)}&limit=6`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!found.ok) return [];
    noteAnswered();
    const docs = ((await found.json()) as { docs?: { key: string; name: string; work_count?: number; alternate_names?: string[] }[] }).docs ?? [];
    const author = docs
      .filter((d) => (d.work_count ?? 0) >= 3 && [d.name, ...(d.alternate_names ?? [])].some((n) => queryCoverage(query, '', [n]) >= 1))
      .sort((x, y) => (y.work_count ?? 0) - (x.work_count ?? 0))[0];
    if (!author) return [];
    const fields = 'key,title,author_name,cover_i,cover_edition_key,first_publish_year,isbn,first_sentence,number_of_pages_median,subject,publisher,edition_count';
    const works = await fetch(`${OPEN_LIBRARY_SEARCH_URL}?author_key=${encodeURIComponent(author.key)}&sort=editions&limit=30&fields=${fields}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!works.ok) return [];
    const docsOfWorks = ((await works.json()) as OpenLibrarySearchResponse).docs;
    const notABook = /\b(interviews?|conversations?|collected|collection|omnibus|box(?:ed)? set|anthology|selected|reader|companion|biography|guide to|essays?|letters|trilogy|saga|quartet|summary|study guide|analysis)\b/i;
    return docsOfWorks
      .filter((d) => !notABook.test(d.title) && !isNotTheBook(d.title, query))
      .slice(0, 12)
      .map((d) => ({ ...toOpenLibraryCandidate(d, targetLang), readers: d.edition_count ?? 0 }));
  } catch (err) {
    logger.warn({ err }, 'Open Library author search failed');
    return [];
  }
}

async function searchBookMetadataUncached(trimmed: string, targetLang?: string): Promise<MetadataCandidate[]> {
  const digits = cleanIsbn(trimmed);
  if (digits) return searchByIsbn(digits);

  let searchTerms = [trimmed];
  if (targetLang && targetLang !== 'all') {
    const translated = await translateQuery(trimmed, targetLang);
    if (translated && translated.toLowerCase() !== trimmed.toLowerCase()) {
      searchTerms = [translated, trimmed];
    }
  }

  // A person's name: their best-known books are looked up alongside, and join the list after the title matches.
  const authorWorksSoon = searchAuthorWorks(trimmed, targetLang).catch(() => [] as MetadataCandidate[]);
  const allCandidates: MetadataCandidate[] = [];
  const indexByKey = new Map<string, number>();
  const preferred = (targetLang && targetLang !== 'all' ? normalizeLanguageName(targetLang) : null) ?? 'English';

  for (const term of searchTerms) {
    const candidatesForTerm = await executeWaterfallSearch(term, targetLang);
    for (const c of candidatesForTerm) {
      const key = `${c.title.toLowerCase()}-${(c.authors || []).join(',').toLowerCase()}`;
      const at = indexByKey.get(key);
      if (at === undefined) {
        indexByKey.set(key, allCandidates.length);
        allCandidates.push(c);
      } else {
        // The same book twice (e.g. Indonesian and English Circe): keep the reader's language, and what either
        // catalogue says about how widely it is read.
        const first = allCandidates[at]!;
        const readers = Math.max(first.readers ?? 0, c.readers ?? 0);
        const keep = first.language !== preferred && c.language === preferred ? c : first;
        allCandidates[at] = readers > 0 ? { ...keep, readers } : keep;
      }
    }
    if (allCandidates.length >= 5) break;
  }

  const authorWorks = await withinMs(authorWorksSoon, 2_500, [] as MetadataCandidate[]);
  for (const c of authorWorks) {
    const key = `${c.title.toLowerCase()}-${(c.authors || []).join(',').toLowerCase()}`;
    if (!indexByKey.has(key)) {
      indexByKey.set(key, allCandidates.length);
      allCandidates.push(c);
    }
  }

  const rankedAll = tidyResults(trimmed, authorsOwnBooksFirst(trimmed, rankByTitleMatch(trimmed, allCandidates, preferred)));
  // A person's name: a book titled exactly that (if any) first, then the person's best-known books, then the rest.
  const ranked = (() => {
    if (authorWorks.length < 3) return rankedAll;
    const bare = (t: string) => titleKey(t).replace(/^(the|a|an) /, '');
    // (A study titled with the person's own name, "Terry Pratchett" by someone else, is not that book.)
    const aName = new Set(authorWorks.flatMap((c) => c.authors).map(bare));
    const exact = rankedAll.filter((c) => bare(c.title) === bare(trimmed) && !aName.has(bare(c.title))).slice(0, 2);
    const mine = authorWorks.slice(0, 8);
    const used = new Set([...exact, ...mine].map((c) => `${c.externalSource}:${c.externalId}`));
    return [...exact, ...mine, ...rankedAll.filter((c) => !used.has(`${c.externalSource}:${c.externalId}`))];
  })();
  if (ranked.length > 0) return ranked;

  // Nothing in Latin letters: a Tamil title typed the way it sounds ("por thozhil pazhagu") is asked in Tamil letters too.
  const spellings = tamilSpellings(trimmed).slice(0, 3);
  if (spellings.length > 0) {
    const lists = await Promise.all(spellings.map((spelling) => withinMs(executeWaterfallSearch(spelling, targetLang).catch(() => [] as MetadataCandidate[]), 7_000, [] as MetadataCandidate[]).then((found) => tidyResults(spelling, rankByTitleMatch(spelling, found, 'Tamil')))));
    const seenTitles = new Set<string>();
    const inTamil = lists.flat().filter((c) => (seenTitles.has(c.externalId) ? false : (seenTitles.add(c.externalId), true)));
    if (inTamil.length > 0) return inTamil.slice(0, 8);
  }
  if (trimmed.split(/\s+/).length < 3) return ranked;

  // Nothing close: probably a typo the catalogues' own matching can't forgive ("left hand of darknes"). One more
  // try with the last word dropped, which finds the book by the rest of its title; the result is still judged
  // against what was actually typed, so a wrong book can't slip through.
  const shorter = trimmed.split(/\s+/).slice(0, -1).join(' ');
  const retry: MetadataCandidate[] = [];
  const seenRetry = new Set<string>();
  for (const c of await executeWaterfallSearch(shorter, targetLang, true)) {
    const key = `${c.title.toLowerCase()}-${(c.authors || []).join(',').toLowerCase()}`;
    if (!seenRetry.has(key)) {
      seenRetry.add(key);
      retry.push(c);
    }
  }
  return tidyResults(trimmed, rankByTitleMatch(trimmed, retry, preferred));
}

// Summaries, study guides, box sets and the like are other books about the book, not the book (and a
// reader who searches "dune summary" or "complete collection" does want them).
const NOT_THE_BOOK =
  /\b(summary of|summary:|summary(?=\s*[-–])|conversations on|summaries|book analysis|study guide|analysis of|sparknotes|cliffsnotes|workbook|trivia|companion guide|book set|box(?:ed)? set|boxset|bundle|omnibus|collection set|complete (?:series|collection|works)|\d+[- ]book|(?:vol(?:ume)?s?|parts?)\.? \d+\s*[-–]\s*\d+|books? \d+\s*[-–]\s*\d+)\b|\b\d\s*[-–]\s*\d\)/i;

// The same kind of book in other languages: "Resumen y análisis", "Guía de estudio", "Résumé", "Zusammenfassung".
// Lookarounds instead of \b, which does not see accented letters.
const NOT_THE_BOOK_OTHER =
  /(?<![\p{L}])(res[uú]men(?:es)?|an[aá]lisis|gu[ií]a de (?:estudio|lectura)|gu[ií]a did[aá]ctica|cuaderno de|libro de actividades|fiche de lecture|r[eé]sum[eé]|zusammenfassung|lekt[uü]rehilfe|resumo|riassunto|analisi del)(?![\p{L}])/iu;

export function isNotTheBook(title: string, query: string): boolean {
  const other = NOT_THE_BOOK_OTHER.exec(title)?.[0];
  if (other && !query.toLowerCase().includes(other.toLowerCase().split(/\s+/)[0]!)) return true;
  if (!NOT_THE_BOOK.test(title)) return false;
  // Asked for by name: "dune summary", "lord of the rings box set".
  const wanted = NOT_THE_BOOK.exec(title)?.[0]?.toLowerCase().split(/\s+/) ?? [];
  return !wanted.some((w) => w.length > 3 && query.toLowerCase().includes(w));
}

/** How many of the typed words (three letters or more) the title or its authors hold, give or take one typo. */
export function queryCoverage(query: string, title: string, authors: string[]): number {
  const typed = titleKey(query).split(' ').filter((w) => w.length >= 3 && !['the', 'and', 'for'].includes(w));
  if (typed.length === 0) return 1;
  const words = titleKey(`${title} ${authors.join(' ')}`).split(' ');
  // "lefthand" typed for "left hand": two neighbouring words run together are a word too.
  const have = [...words, ...words.slice(0, -1).map((w, i) => w + words[i + 1]!)];
  // One slip is forgiven in a word of five letters or more; in a four-letter word only two swapped letters are ("wnid").
  const sameLetters = (a: string, b: string) => [...a].sort().join('') === [...b].sort().join('');
  const near = (a: string, b: string) =>
    a === b || (a.length >= 4 && b.length >= 4 && levenshtein(a, b) <= 1 && (Math.max(a.length, b.length) >= 5 || sameLetters(a, b)));
  return typed.filter((w) => have.some((h) => near(w, h))).length / typed.length;
}

/** Edit distance where two neighbouring letters swapped ("wnid" for "wind") count as one slip. */
function levenshtein(a: string, b: string): number {
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push(Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      let value = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, rows[i - 2]![j - 2]! + 1);
      rows[i]![j] = value;
    }
  }
  return rows[a.length]![b.length]!;
}

/** The title without a trailing ". Author" / " by Author" some catalogues append, in a comparable form. */
function editionKey(c: { title: string; authors: string[] }): string {
  let raw = c.title.replace(LANGUAGE_SUFFIX, '');
  // "Kalki's Ponniyin Selvan": the author's own name in front is a label. ("Harry Potter's ..." names no author.)
  const owner = /^([^:;(\[]*?)['’]s\s+/.exec(raw);
  const names = new Set(c.authors.flatMap((a) => titleKey(a).split(' ')));
  if (owner && titleKey(owner[1]!).split(' ').some((w) => w.length > 2 && names.has(w))) raw = raw.slice(owner[0].length);
  const part = partNumber(raw);
  let title = titleKey(raw.split(/\s*[:;(\[]/)[0] ?? raw).replace(/^(the|a|an) /, '');
  for (const author of c.authors) {
    const a = titleKey(author);
    if (a && title.endsWith(` ${a}`)) title = title.slice(0, -a.length - 1).trim();
  }
  // Edition labels are not part of which book it is ("Annotated", "Illustrated", "Lettered Edition"), nor is "and" vs "&".
  title = title
    .replace(/ by [a-z ]+$/, '')
    .replace(/\b(?:annotated|illustrated|lettered|deluxe|collector s|collectors|abridged|unabridged|large print|reprint|revised|anniversary|b w|bw)(?: edition| ed)?\b/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // "Part IV" and "Part 4" are one volume, and each volume is its own book.
  if (part) title = `${title.replace(PART, ' ').replace(/\s+/g, ' ').trim()} #${part}`;
  return title;
}

/** What follows a colon or bracket, without the words that only say what kind of edition or book it is. */
function subtitleKey(title: string): string {
  const tail = /[:(\[](.*)$/.exec(title.replace(LANGUAGE_SUFFIX, ''))?.[1] ?? '';
  return titleKey(tail)
    .replace(/\b(?:a|an|the|novel|novella|memoir|story|stories|book|edition|ed|series|annotated|illustrated|deluxe|abridged|unabridged|reprint|revised|anniversary|paperback|hardcover|classics?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LANGUAGE_SUFFIX = /\s*[-–(]\s*(?:english|tamil|hindi|telugu|malayalam|kannada|french|german|spanish)(?: edition)?\)?\s*$/i;
const PART = /\b(?:part|vol(?:ume)?|book)\.?\s*(\d{1,2}|[ivx]{1,5})\b/i;
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

function partNumber(title: string): number {
  const found = PART.exec(title)?.[1]?.toLowerCase();
  return found ? (ROMAN[found] ?? (Number(found) || 0)) : 0;
}

// "de Saint-Exupery, Antoine" (surname first) and "Antoine de Saint Exupery" are the same person.
const surname = (author: string | undefined) => titleKey((author ?? '').includes(',') ? author!.split(',')[0]! : (author ?? '')).split(' ').pop() ?? '';

/** The people in a credit list: some catalogues join a translator and a narrator to the author in one string. */
const people = (authors: string[]) => authors.flatMap((a) => a.split(/\s*(?:&|;|\/|\band\b)\s*/i)).filter(Boolean);

/** The same name, allowing for how it gets spelled from another script ("Dostoyevsky", "Kirushnamoorthy"). */
function samePerson(a: string, b: string): boolean {
  const [x, y] = [surname(a), surname(b)];
  if (x === y) return true;
  // A lone pen name ("Kalki") against the fuller credit ("Kalki R. Krishnamurthy").
  const [first, second] = [titleKey(a).split(' '), titleKey(b).split(' ')];
  if ((first.length === 1 && second.includes(x)) || (second.length === 1 && first.includes(y))) return true;
  if (Math.min(x.length, y.length) < 6) return false;
  const slips = levenshtein(x, y);
  if (slips <= 2) return true;
  const sameGivenName = titleKey(a).split(' ')[0] === titleKey(b).split(' ')[0];
  return sameGivenName && slips <= Math.floor(Math.max(x.length, y.length) / 3);
}

/**
 * What a reader should see for a search: no summaries or box sets, nothing that doesn't hold most of what
 * was typed, and one entry per book (not one per edition: the richest, and the one credited to fewest
 * people, since a graphic-novel adaptation lists its adapters beside the author).
 */
export function tidyResults<T extends MetadataCandidate>(query: string, ranked: T[]): T[] {
  // "Unknown" as an author is a catalogue's way of saying nobody is named.
  // ("Jane Jane" is a catalogue's botched credit, the same as none.)
  const named = ranked.map((c) => ({
    ...c,
    authors: c.authors.filter((a) => {
      if (/^unknown(?: author)?$/i.test(a.trim())) return false;
      const parts = titleKey(a).split(' ').filter(Boolean);
      return !(parts.length > 1 && new Set(parts).size === 1);
    }),
  }));
  const asked = named.filter((c) => !isNotTheBook(c.title, query) && queryCoverage(query, `${c.title} ${c.seriesName ?? ''}`, c.authors) >= 0.6);
  // A long title that holds another result's whole title and is by someone else is writing about that book
  // ("Blood, Genes and Gender in Octavia Butler's Kindred and Dawn"), not another edition of it.
  const wordsOf = (t: string) => titleKey(t).split(' ').filter(Boolean);
  const relevant = asked.filter((c) => {
    const mine = wordsOf(c.title);
    const key = ` ${mine.join(' ')} `;
    return !asked.some((o) => {
      if (o === c) return false;
      const theirs = wordsOf(o.title);
      return (
        theirs.length >= 1 &&
        mine.length >= theirs.length + 5 &&
        key.includes(` ${theirs.join(' ')} `) &&
        !c.authors.some((a) => o.authors.some((b) => surname(a) === surname(b)))
      );
    });
  });
  // An entry titled with a series name alone is not one of its books: it must not absorb them.
  const widelyRead = new Map<string, Set<string>>();
  for (const c of relevant) {
    const sub = subtitleKey(c.title);
    if (sub && (c.readers ?? 0) >= 100) widelyRead.set(editionKey(c), (widelyRead.get(editionKey(c)) ?? new Set()).add(sub));
  }
  const namesSeveral = (key: string) => (widelyRead.get(key)?.size ?? 0) > 1;
  const richness = (c: T) => (c.coverImageUrl ? 2 : 0) + (c.firstPublishYear ? 1 : 0) + (c.pageCount ? 1 : 0) + (c.description ? 1 : 0) + ((c.genres?.length ?? 0) > 0 ? 1 : 0);
  const kept: T[] = [];
  for (const c of relevant) {
    const key = editionKey(c);
    const twin = kept.findIndex((k) => {
      if (editionKey(k) !== key) return false;
      // "Mistborn: The Final Empire" and "Mistborn: The Well of Ascension" are two books.
      const [a, b] = [subtitleKey(c.title), subtitleKey(k.title)];
      if (a && b && !a.includes(b) && !b.includes(a)) return false;
      if (!a !== !b && namesSeveral(key)) return false;
      // An entry that names nobody is the same title with a gap in its record.
      if (k.authors.length === 0 || c.authors.length === 0) return true;
      // The same book: a person credited on one is the first author of the other.
      const [mine, theirs] = [people(c.authors), people(k.authors)];
      return theirs.some((x) => samePerson(x, mine[0]!)) || mine.some((x) => samePerson(x, theirs[0]!));
    });
    if (twin === -1) {
      kept.push(c);
    } else {
      const k = kept[twin]!;
      // Fewest credited people wins (an adaptation lists its adapters), but "no author" is a gap, not a short list.
      const credits = (x: T) => (x.authors.length === 0 ? 99 : people(x.authors).length);
      const winner = credits(c) < credits(k) || (credits(c) === credits(k) && richness(c) > richness(k)) ? c : k;
      // The year a book was first published is the earliest any entry gives (a film tie-in edition says 2021 for a 1965 novel).
      const years = [c.firstPublishYear, k.firstPublishYear].filter((y): y is number => typeof y === 'number' && y > 0);
      const readers = Math.max(c.readers ?? 0, k.readers ?? 0);
      // The plainer of the two titles, without a catalogue's decoration.
      const other = winner === c ? k : c;
      // Never one that only lost its leading article: "Stand" is not a plainer "The Stand".
      const withoutArticle = (s: string) => s.trim().toLowerCase().replace(/^(?:the|a|an|le|la|el|der|die|das) /, '');
      const sameBook = withoutArticle(other.title) === withoutArticle(winner.title);
      const withArticle = other.title.length > winner.title.length ? other.title : winner.title;
      const title = sameBook && other.title.toLowerCase() !== winner.title.toLowerCase() ? withArticle :
        other.title.length < winner.title.length &&
        other.title.toLowerCase() !== winner.title.toLowerCase() &&
        withoutArticle(other.title) !== withoutArticle(winner.title)
          ? other.title
          : winner.title;
      kept[twin] = {
        ...winner,
        title,
        ...(years.length > 0 ? { firstPublishYear: Math.min(...years) } : {}),
        ...(readers > 0 ? { readers } : {}),
      };
    }
  }
  // Several credits for one title: when most of them agree on an author, the lone others are mislabelled
  // editions or look-alikes ("The Hobbit" by six different people), not other books. Where there is no
  // clear majority (two books that share a title) all stay.
  const byKey = new Map<string, T[]>();
  for (const c of kept) byKey.set(editionKey(c), [...(byKey.get(editionKey(c)) ?? []), c]);
  const dominant = new Map<string, string>();
  for (const [key, group] of byKey) {
    const counts = new Map<string, number>();
    for (const c of group) counts.set(surname(c.authors[0]), (counts.get(surname(c.authors[0])) ?? 0) + 1);
    const [top, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (count >= 2) dominant.set(key, top);
  }
  // A bare record (no cover, no year) under a title that has a real one is a catalogue's stray.
  const withCover = new Set(kept.filter((c) => c.coverImageUrl).map(editionKey));
  // Books that share a title are listed by how widely they are read; the places those titles took stay theirs.
  const byHolding = new Map<string, T[]>();
  for (const c of kept) byHolding.set(editionKey(c), [...(byHolding.get(editionKey(c)) ?? []), c]);
  // Among books sharing a title, the one most of the entries credit comes first (an adaptation or a namesake is a
  // lone credit), then the one more widely read, then the older (a retelling comes after the original).
  // Counted over every edition found, before twins were merged: three catalogue entries for Saint-Exupery outweigh one for Sfar.
  const consensus = new Map<string, string>();
  const tally = new Map<string, Map<string, number>>();
  for (const c of relevant) {
    const per = tally.get(editionKey(c)) ?? new Map<string, number>();
    per.set(surname(c.authors[0]), (per.get(surname(c.authors[0])) ?? 0) + 1);
    tally.set(editionKey(c), per);
  }
  for (const [key, per] of tally) {
    const [top, count] = [...per.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (count >= 2 && top) consensus.set(key, top);
  }
  const agreed = (c: T, key: string) => (consensus.get(key) !== undefined && (surname(c.authors[0]) === consensus.get(key) || c.authors.some((a) => surname(a) === consensus.get(key))) ? 1 : 0);
  const stray = (c: T) => ((c.readers ?? 0) <= 2 ? 1 : 0);
  for (const [key, group] of byHolding) {
    group.sort(
      (a, b) =>
        agreed(b, key) - agreed(a, key) ||
        stray(a) - stray(b) ||
        (b.readers ?? 0) - (a.readers ?? 0) ||
        (a.firstPublishYear ?? 9999) - (b.firstPublishYear ?? 9999),
    );
  }
  const held = kept.map((c) => byHolding.get(editionKey(c))!.shift()!);
  // Volumes follow the whole work, first to last.
  const ordered = [...held.filter((c) => !partNumber(c.title)), ...held.filter((c) => partNumber(c.title)).sort((a, b) => partNumber(a.title) - partNumber(b.title))];
  // A namesake nobody has read ("1984" by Mary Shelley, one reader) stands after the books people mean.
  const wellRead = new Set(held.filter((c) => (c.readers ?? 0) >= 100).map((c) => titleKey(c.title).split(' ')[0]));
  const namesake = (c: T) => ((c.readers ?? 0) <= 2 && wellRead.has(titleKey(c.title).split(' ')[0]) ? 1 : 0);
  ordered.sort((a, b) => namesake(a) - namesake(b));
  // "... - Slytherin Edition" is a variant of the plain book: it stands after the plain ones.
  const themed = (c: T) => /\s[-–:]\s[^-–:]*\bedition\s*$/i.test(c.title);
  ordered.sort((a, b) => Number(themed(a)) - Number(themed(b)));
  // With two or more credited results, one that names nobody is a catalogue's loose end.
  const credited = ordered.filter((c) => c.authors.length > 0).length;
  return ordered
    .filter((c) => c.authors.length > 0 || credited < 2)
    .filter((c) => c.coverImageUrl || c.firstPublishYear || !withCover.has(editionKey(c)))
    .filter((c) => {
      const top = dominant.get(editionKey(c));
      return top === undefined || surname(c.authors[0]) === top || c.authors.some((a) => surname(a) === top);
    })
    .slice(0, MAX_TIDY_RESULTS);
}

const MAX_TIDY_RESULTS = 8;

function titleKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Closest titles first, keeping each provider's own order among equals: an exact title, then
 * the title before its subtitle, then titles containing every typed word, then the rest.
 */
export function rankByTitleMatch<T extends { title: string; language?: string | null }>(
  query: string,
  candidates: T[],
  preferredLanguage = 'English',
): T[] {
  // A Latin-script query matches editions in many languages equally ("Circe"); among equal
  // matches the reader's language comes first. A query in another script already says which.
  const latinQuery = !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(query);
  const otherLanguage = (c: T) => (latinQuery && c.language && c.language !== preferredLanguage ? 1 : 0);
  const q = titleKey(query).replace(/^(the|a|an) /, '');
  const words = q.split(' ').filter(Boolean);
  const score = (c: T) => {
    const full = titleKey(c.title).replace(/^(the|a|an) /, '');
    const main = titleKey(c.title.split(/\s*[:;(\[]/)[0] ?? c.title).replace(/^(the|a|an) /, '');
    if (full === q) return 4;
    if (main === q) return 3;
    const titleWords = new Set(full.split(' '));
    if (words.length > 0 && words.every((w) => titleWords.has(w))) return 2;
    return 0;
  };
  return candidates
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => b.s - a.s || otherLanguage(a.c) - otherLanguage(b.c) || a.i - b.i)
    .map((x) => x.c);
}

// Fetches book synopsis / description once per add, supporting Google Books,
// Hardcover, Inventaire, Wikipedia, and Open Library.
const ENGLISH_WORDS = new Set(['the', 'and', 'of', 'to', 'a', 'in', 'is', 'was', 'he', 'she', 'it', 'his', 'her', 'that', 'with', 'for', 'as', 'on', 'at', 'by', 'an', 'be', 'but', 'from', 'their', 'they', 'who', 'when', 'what', 'which', 'one', 'has', 'had', 'are', 'not', 'this', 'new', 'into']);

/**
 * A catalogue description fit to show as a book's synopsis: long enough to be one (a first sentence or a
 * two-word blurb is not), and, for a book the reader has in English, written in English ("Da war eine Mauer.").
 */
export function usableSynopsis(text: string | null | undefined, language?: string | null): string | null {
  const trimmed = (text ?? '').trim();
  if (trimmed.length < 60) return null;
  if (language && !/^en/i.test(language)) return trimmed;
  const words = trimmed.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length === 0) return null;
  // Not Latin script at all (or mostly accented words): not English.
  if (words.filter((w) => /^[a-z]+$/.test(w)).length / words.length < 0.8) return null;
  const hits = words.filter((w) => ENGLISH_WORDS.has(w)).length;
  return hits / words.length >= 0.1 ? trimmed : null;
}

export async function fetchWorkDescription(
  sourceOrExternalId: string,
  maybeExternalId?: string,
): Promise<string | null> {
  if (!platform().catalogue) return null;
  const source = maybeExternalId ? sourceOrExternalId : 'open-library';
  const externalId = maybeExternalId ?? sourceOrExternalId;

  if (source === 'google-books') {
    return fetchGoogleBooksDescription(externalId);
  }
  if (source === 'hardcover') {
    return fetchHardcoverDescription(externalId);
  }
  if (source === 'inventaire') {
    return fetchInventaireDescription(externalId);
  }
  if (source === 'wikipedia') {
    return fetchWikipediaDescription(externalId);
  }
  return fetchOpenLibraryDescription(externalId);
}

