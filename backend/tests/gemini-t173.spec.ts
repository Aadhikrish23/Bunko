import { expect, test } from '@playwright/test';
import axios from 'axios';
import { buildSearchPrompt, parseGeminiBooks } from '../src/modules/metadata/gemini-search';
import { FIT_ASK, isBookTalk } from '../src/modules/assistant/domains/books/conversation/bookTalk';
import { bestCandidate, titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
import { buildAnswerPrompt } from '../src/modules/assistant/domains/books/prompts/answerPrompt';
import AIConfig from '../src/modules/assistant/config/AIConfig';
import geminiClient from '../src/modules/assistant/clients/GeminiClient';
import type { AIRequestContext } from '../src/modules/assistant/conversation/AIRequestContext';

type Writable<T> = { -readonly [K in keyof T]: T[K] };
const config = AIConfig as Writable<typeof AIConfig>;
const http = axios as { post: unknown };

test.describe('Gemini book search (T-173)', () => {
  test('the reply is turned into catalogue entries', () => {
    const raw = 'Here you go:\n```json\n[{"title":"குமரி","authors":["வ. கீரா"],"year":2024,"language":"Tamil","isbn":"978-81-8368-332-6","publisher":"X","pages":"220","genres":["Novel"],"description":"A village story."},{"title":"குமரி","authors":["வ. கீரா"]},{"title":"","authors":[]},{"nope":1}]\n```';
    const books = parseGeminiBooks(raw);
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({ externalSource: 'gemini', title: 'குமரி', authors: ['வ. கீரா'], firstPublishYear: 2024, pageCount: 220, externalId: '9788183683326' });
    expect(books[0]!.coverImageUrl).toContain('9788183683326');
  });

  test('nothing usable gives an empty list', () => {
    expect(parseGeminiBooks('I found nothing.')).toEqual([]);
    expect(parseGeminiBooks('[not json')).toEqual([]);
    expect(parseGeminiBooks('[]')).toEqual([]);
  });

  test('an entry without ISBN still gets a stable id, and a silly year is dropped', () => {
    const [a] = parseGeminiBooks('[{"title":"Piranesi","authors":["Susanna Clarke"],"year":12}]');
    const [b] = parseGeminiBooks('[{"title":"Piranesi","authors":["Susanna Clarke"]}]');
    expect(a!.externalId).toBe(b!.externalId);
    expect(a!.firstPublishYear).toBeNull();
  });

  test('the prompt carries the query and asks for real books only', () => {
    const p = buildSearchPrompt('por thozhil "pazhagu"', 'ta');
    expect(p).toContain('por thozhil');
    expect(p).toMatch(/Never invent/);
    expect(p).toContain('Tamil script');
  });
});

test.describe('Gemini client (T-173)', () => {
  const post = axios.post;
  test.afterEach(() => {
    http.post = post;
    config.geminiApiKey = undefined;
  });

  test('sends the key in a header, asks for Google Search, and reads text and sources', async () => {
    config.geminiApiKey = 'test-key';
    let seen: { url: string; body: { tools?: unknown }; config: { headers: Record<string, string> } } | undefined;
    http.post = async (url: string, body: { tools?: unknown }, cfg: { headers: Record<string, string> }) => {
      seen = { url, body, config: cfg };
      return { status: 200, data: { candidates: [{ content: { parts: [{ text: '[{"title":"A"}]' }] }, groundingMetadata: { groundingChunks: [{ web: { title: 'T', uri: 'https://e.test/a' } }] } }] } };
    };
    const reply = await geminiClient.generateWithSearch('find');
    expect(reply.text).toBe('[{"title":"A"}]');
    expect(reply.sources).toEqual([{ title: 'T', uri: 'https://e.test/a' }]);
    expect(seen!.url).not.toContain('test-key');
    expect(seen!.config.headers['x-goog-api-key']).toBe('test-key');
    expect(seen!.body.tools).toEqual([{ google_search: {} }]);
  });

  test('no key: says so instead of calling Google', async () => {
    config.geminiApiKey = undefined;
    await expect(geminiClient.generate('hi')).rejects.toThrow(/GEMINI_API_KEY/);
  });
});

test.describe('"is it for me?" (T-173)', () => {
  test('is recognised as a question about a book, with the book named', () => {
    for (const q of ['would i like kumari by va keera', 'is piranesi for me?', 'should i read the hobbit']) {
      expect(isBookTalk(q), q).toBe(true);
      expect(FIT_ASK.test(q), q).toBe(true);
    }
    expect(titlesAsked('would i like Kumari by Va Keera?')[0]).toMatch(/kumari/i);
    expect(titlesAsked('is Piranesi for me?')[0]).toBe('Piranesi');
  });

  test('a same-titled book by someone else is not the one asked for', () => {
    const nepal = { externalSource: 'x', externalId: '1', title: 'Kumari', authors: ['Isabella Tree'], coverImageUrl: null, firstPublishYear: 1998 };
    expect(bestCandidate('Kumari by Va Keera', [nepal])).toBeUndefined();
    expect(bestCandidate('Kumari by Isabella Tree', [nepal])).toBe(nepal);
    expect(bestCandidate('Kumari', [nepal])).toBe(nepal);
  });

  test('the answer prompt asks for a verdict tied to the reader and forbids guessing', () => {
    const prompt = buildAnswerPrompt('is it for me?', { library: { books: [] }, recentExchanges: [], facts: 'x' } as unknown as AIRequestContext);
    expect(prompt).toMatch(/clear verdict/);
    expect(prompt).toMatch(/probably/);
  });
});
