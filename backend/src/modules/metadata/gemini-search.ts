import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { redisConnection } from '../../lib/queue';
import geminiClient from '../assistant/clients/GeminiClient';
import { AIQuotaError } from '../assistant/runtime/errors/AIProviderUnavailableError';
import AIConfig from '../assistant/config/AIConfig';
import { cleanIsbn } from './search-helpers';
import type { MetadataCandidate } from './metadata.service';

/**
 * Book search through Gemini with Google Search (T-173): the catalogues hold very little Tamil and other Indian
 * languages, the open web holds a lot. The model reads what Google finds and answers with real books only.
 */
export function geminiSearchEnabled(): boolean {
  return Boolean(AIConfig.geminiApiKey) && env.GEMINI_SEARCH_DAILY_CAP > 0 && process.env.AI_PROVIDER !== 'mock';
}

/** Google Search grounding needs a billed project: the free tier answers 429. After one, searches skip Gemini for a while. */
let searchBlockedUntil = 0;

/** Each search is a billable/limited Google Search call: a day's worth is capped (UTC day). */
async function takeSearchAllowance(): Promise<boolean> {
  const key = `gemini:search:${new Date().toISOString().slice(0, 10)}`;
  try {
    const used = await redisConnection.incr(key);
    if (used === 1) await redisConnection.expire(key, 2 * 24 * 3600);
    return used <= env.GEMINI_SEARCH_DAILY_CAP;
  } catch {
    // No counter to check: don't let that block a search the reader asked for.
    return true;
  }
}

export function buildSearchPrompt(query: string, lang?: string): string {
  const language = lang && lang !== 'all' ? ` The reader prefers books in this language: ${lang}.` : '';
  return `You are the book lookup behind a reading journal. Use Google Search to find real, published books for this search text: "${query.replace(/"/g, "'")}".
The text may be a title, part of a title, an author's name, or an ISBN, and may be written in Tamil, Hindi or another script, or as a rough English spelling of such a title (for example "kumari by va keera" or "por thozhil pazhagu").${language}
- If it is an author's name, list that author's best-known books.
- Give a book's title in the script it is published in (Tamil titles in Tamil script), and the author's name the same way.
- Only include books that Google Search results show exist. Never invent a title, author or ISBN. If you find nothing real, return [].
- Up to 8 books, most relevant first. Leave a field null when the pages do not say.
Reply with ONLY a JSON array, no prose and no code fence. Each item: {"title": string, "authors": string[], "year": number|null, "language": string|null, "isbn": string|null, "publisher": string|null, "pages": number|null, "genres": string[], "description": string|null}
"description" is one sentence in your own words (never a quote from the book or its blurb).`;
}

function asText(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
function asNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Turns the model's reply into catalogue entries, dropping anything that is not plainly a book. */
export function parseGeminiBooks(raw: string): MetadataCandidate[] {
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
  const out: MetadataCandidate[] = [];
  const seen = new Set<string>();
  for (const item of items.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = asText(r.title);
    if (!title || title.length > 200) continue;
    const authors = (Array.isArray(r.authors) ? r.authors : []).map(asText).filter((a): a is string => !!a && !/^unknown/i.test(a)).slice(0, 4);
    const dedupe = `${title.toLowerCase()}|${(authors[0] ?? '').toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const isbn = cleanIsbn(asText(r.isbn) ?? '') ?? null;
    const year = asNumber(r.year);
    out.push({
      externalSource: 'gemini',
      externalId: isbn ?? `gemini:${Buffer.from(dedupe).toString('base64url').slice(0, 40)}`,
      title,
      authors,
      coverImageUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg` : null,
      firstPublishYear: year && year >= 1000 && year <= new Date().getFullYear() + 1 ? year : null,
      description: asText(r.description),
      language: asText(r.language),
      pageCount: asNumber(r.pages),
      publisher: asText(r.publisher),
      genres: (Array.isArray(r.genres) ? r.genres : []).map(asText).filter((g): g is string => !!g).slice(0, 5),
    });
  }
  return out;
}

/** Books Google Search finds for the query, or [] (no key, daily cap reached, a slow or failed call). */
export async function searchBooksWithGemini(query: string, lang?: string): Promise<MetadataCandidate[]> {
  if (!geminiSearchEnabled() || Date.now() < searchBlockedUntil) return [];
  if (!(await takeSearchAllowance())) {
    logger.info('Gemini book search: daily cap reached, using the catalogues');
    return [];
  }
  try {
    const reply = await geminiClient.generateWithSearch(buildSearchPrompt(query, lang));
    return parseGeminiBooks(reply.text);
  } catch (err) {
    if (err instanceof AIQuotaError) searchBlockedUntil = Date.now() + 60 * 60 * 1000;
    logger.warn({ err }, 'Gemini book search failed');
    return [];
  }
}
