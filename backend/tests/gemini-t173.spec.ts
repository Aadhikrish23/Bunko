import { expect, test } from '@playwright/test';
import axios from 'axios';
import { FIT_ASK, isBookTalk } from '../src/modules/assistant/domains/books/conversation/bookTalk';
import { bestCandidate, titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
import { buildAnswerPrompt } from '../src/modules/assistant/domains/books/prompts/answerPrompt';
import AIConfig from '../src/modules/assistant/config/AIConfig';
import geminiClient from '../src/modules/assistant/clients/GeminiClient';
import type { AIRequestContext } from '../src/modules/assistant/conversation/AIRequestContext';

type Writable<T> = { -readonly [K in keyof T]: T[K] };
const config = AIConfig as Writable<typeof AIConfig>;
const http = axios as { post: unknown };

test.describe('Gemini client (T-173)', () => {
  const post = axios.post;
  test.afterEach(() => {
    http.post = post;
    config.geminiApiKey = undefined;
  });

  test('sends the key in a header and reads the text', async () => {
    config.geminiApiKey = 'test-key';
    let seen: { url: string; body: unknown; config: { headers: Record<string, string> } } | undefined;
    http.post = async (url: string, body: unknown, cfg: { headers: Record<string, string> }) => {
      seen = { url, body, config: cfg };
      return { status: 200, data: { candidates: [{ content: { parts: [{ text: '[{"title":"A"}]' }] } }] } };
    };
    expect(await geminiClient.generate('find')).toBe('[{"title":"A"}]');
    expect(seen!.url).not.toContain('test-key');
    expect(seen!.config.headers['x-goog-api-key']).toBe('test-key');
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
