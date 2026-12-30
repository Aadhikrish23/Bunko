import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { redisConnection } from '../../lib/queue';
import { generateWithFallback } from '../assistant/providers/GeminiProvider';
import { cleanIsbn } from './search-helpers';
import { queryCoverage, searchGoogleBooksFeedByIsbn, type MetadataCandidate } from './metadata.service';

/**
 * Book search through the open web (T-174). The catalogues hold little Tamil and other Indian-language books; the web
 * holds a lot. Tavily finds pages, a model reads them and lists the books they describe, and then code checks every
 * book before it is shown: the title must be written in the pages, must be the thing asked for, and an ISBN must
 * resolve to that book in Google's ISBN feed.
 */
export function webSearchEnabled(): boolean {
  return Boolean(env.TAVILY_API_KEY) && env.WEB_SEARCH_DAILY_CAP > 0 && process.env.AI_PROVIDER !== 'mock';
}

/** Tavily answers 429/432/433/434 when the plan or the rate is used up: skip it for a while after one. */
let blockedUntil = 0;

/** Each search spends a credit from a monthly allowance: a day's worth is capped (UTC day). */
async function takeAllowance(): Promise<boolean> {
  const key = `web-search:${new Date().toISOString().slice(0, 10)}`;
  try {
    const used = await redisConnection.incr(key);
    if (used === 1) await redisConnection.expire(key, 2 * 24 * 3600);
    return used <= env.WEB_SEARCH_DAILY_CAP;
  } catch {
    return true;
  }
}

export interface WebPage {
  title: string;
  url: string;
  content: string;
}

const NON_LATIN = /[^\u0000-\u024F\s\p{P}\p{S}\p{N}]/u;

/** English words next to a Tamil-only query: Tavily answers a bare Tamil title with unrelated guides. */
export function buildWebQuery(query: string, lang?: string): string {
  const tamil = lang === 'ta' || /[\u0B80-\u0BFF]/.test(query);
  return `${query} ${tamil ? 'Tamil novel book' : 'book'} author publisher`;
}

async function fetchPages(query: string): Promise<WebPage[]> {
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query, max_results: 6, search_depth: 'basic' }),
    signal: AbortSignal.timeout(7000),
  });
  if (response.status === 429 || (response.status >= 432 && response.status <= 434)) {
    blockedUntil = Date.now() + 60 * 60 * 1000;
    throw new Error(`Tavily answered ${response.status}`);
  }
  if (!response.ok) throw new Error(`Tavily answered ${response.status}`);
  const body = (await response.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
  return (body.results ?? [])
    .map((r) => ({ title: r.title ?? '', url: r.url ?? '', content: (r.content ?? '').replace(/\s+/g, ' ').trim() }))
    .filter((r) => r.url && (r.title || r.content));
}

export function buildExtractionPrompt(query: string, pages: WebPage[]): string {
  const text = pages.map((p, i) => `[${i + 1}] ${p.title} (${p.url})\n${p.content.slice(0, 800)}`).join('\n\n');
  return `A reader of a book journal searched for: "${query.replace(/"/g, "'")}".
Below are web search results. List the real BOOKS that these pages describe and that match the search (a title, a part of a title, or an author's books). Rules:
- Books only: never a film, song, person, shop or article. A film named like a book is not the book.
- Use only what the pages say. Never add a book, author, ISBN, year or publisher from memory. Leave a field null when the pages don't say.
- "title" must be written exactly as it appears in the pages, in the script it appears in.
- "evidence": a phrase of at most 100 characters copied word for word from the pages that mentions the title.
- "matches": true only if the book is what the search asks for; false for a similarly named different book.
- At most 8 books, best match first. If no page describes a matching book, reply [].
Reply with ONLY a JSON array, no prose, no code fence. Each item: {"title": string, "authors": string[], "year": number|null, "language": string|null, "isbn": string|null, "publisher": string|null, "pages": number|null, "evidence": string, "matches": boolean}

Results:
${text}`;
}

function asText(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
function asNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Letters and marks only, so spacing and punctuation differences between a title and a page do not matter. */
function squash(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

interface Extracted {
  candidate: MetadataCandidate;
  matches: boolean;
  evidence: string | null;
}

export function parseExtractedBooks(raw: string): Extracted[] {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let items: unknown;
  try {
    items = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const out: Extracted[] = [];
  const seen = new Set<string>();
  for (const item of items.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = asText(r.title);
    if (!title || title.length > 200) continue;
    const authors = (Array.isArray(r.authors) ? r.authors : []).map(asText).filter((a): a is string => !!a && !/^unknown/i.test(a)).slice(0, 4);
    const dedupe = `${squash(title)}|${squash(authors[0] ?? '')}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const isbn = cleanIsbn(asText(r.isbn) ?? '') ?? null;
    const year = asNumber(r.year);
    out.push({
      matches: r.matches !== false,
      evidence: asText(r.evidence),
      candidate: {
        externalSource: 'web',
        externalId: isbn ?? `web:${Buffer.from(dedupe).toString('base64url').slice(0, 40)}`,
        title,
        authors,
        coverImageUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg` : null,
        firstPublishYear: year && year >= 1000 && year <= new Date().getFullYear() + 1 ? year : null,
        language: asText(r.language),
        pageCount: asNumber(r.pages),
        publisher: asText(r.publisher),
        genres: [],
      },
    });
  }
  return out;
}

/**
 * The exact-title check. A book is kept only when its title is written in the pages the search returned, the model
 * says it is what was asked for, and -- when the query is in the same script as the title -- the title holds the typed
 * words (a search for நிழல்முற்றம் must not be answered with "நிழல் தடயம்").
 */
export function verifyBooks(query: string, pages: WebPage[], extracted: Extracted[]): MetadataCandidate[] {
  const corpus = squash(pages.map((p) => `${p.title} ${p.content}`).join(' '));
  const kept: MetadataCandidate[] = [];
  for (const { candidate, matches } of extracted) {
    if (!matches || candidate.authors.length === 0) continue;
    if (!corpus.includes(squash(candidate.title))) continue;
    const sameScript = NON_LATIN.test(query) === NON_LATIN.test(candidate.title);
    if (sameScript && queryCoverage(query, candidate.title, candidate.authors) < 0.8) continue;
    kept.push(candidate);
  }
  return kept;
}

/** An ISBN a page gave is kept only when Google's ISBN feed says it is this book; the feed's details fill the gaps. */
async function confirmIsbn(book: MetadataCandidate): Promise<MetadataCandidate> {
  const isbn = book.externalId.startsWith('web:') ? null : book.externalId;
  if (!isbn) return book;
  const found = (await searchGoogleBooksFeedByIsbn(isbn))[0];
  const same = found && (squash(found.title).includes(squash(book.title)) || squash(book.title).includes(squash(found.title)));
  if (found && same) {
    return {
      ...book,
      authors: book.authors.length ? book.authors : found.authors,
      pageCount: book.pageCount ?? found.pageCount ?? null,
      publisher: book.publisher ?? found.publisher ?? null,
      firstPublishYear: book.firstPublishYear ?? found.firstPublishYear ?? null,
      coverImageUrl: found.coverImageUrl ?? book.coverImageUrl,
    };
  }
  // The ISBN could not be tied to this book: the book stays, the number goes.
  return { ...book, externalId: `web:${Buffer.from(squash(book.title)).toString('base64url').slice(0, 40)}`, coverImageUrl: null };
}

/** Books the open web shows for the query, checked; [] when there is no key, the day's allowance is used, or nothing real was found. */
export async function searchBooksOnWeb(query: string, lang?: string): Promise<MetadataCandidate[]> {
  if (!webSearchEnabled() || Date.now() < blockedUntil) return [];
  if (!(await takeAllowance())) {
    logger.info('Web book search: the day\'s allowance is used, using the catalogues');
    return [];
  }
  try {
    const pages = await fetchPages(buildWebQuery(query, lang));
    if (pages.length === 0) return [];
    const raw = await generateWithFallback(buildExtractionPrompt(query, pages), 12_000);
    const verified = verifyBooks(query, pages, parseExtractedBooks(raw));
    const confirmed = await Promise.all(verified.slice(0, 8).map(confirmIsbn));
    // No ISBN tied to the book: shown, and kept in our catalogue, but marked for the reader to check.
    return confirmed.map((c) => (c.externalId.startsWith('web:') ? { ...c, unconfirmed: true } : c));
  } catch (err) {
    logger.warn({ err }, 'Web book search failed');
    return [];
  }
}
