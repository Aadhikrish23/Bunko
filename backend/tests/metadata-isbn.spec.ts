import { test, expect } from '@playwright/test';
import { searchBookMetadata } from '../src/modules/metadata/metadata.service';

// A scanned barcode searches by ISBN (owner, 2026-12-22): the title can't "match" thirteen digits,
// so what the catalogue returns for that ISBN is the answer.

test('an ISBN search asks for that ISBN and keeps what comes back', async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    const docs = url.includes('openlibrary.org') ? [{ key: '/works/OL1W', title: 'Pride and Prejudice', author_name: ['Jane Austen'] }] : [];
    return new Response(JSON.stringify({ docs, items: [], data: { editions: [] } }), { status: 200 });
  }) as typeof fetch;
  try {
    // A made-up number each run, so a cached answer can't stand in for the call.
    const isbn = `978${String(Date.now()).slice(-10)}`;
    const found = await searchBookMetadata(isbn);
    expect(found.map((c) => c.title)).toEqual(['Pride and Prejudice']);
    expect(asked.some((u) => u.includes(`q=isbn:${isbn}`))).toBe(true);
  } finally {
    globalThis.fetch = real;
  }
});
