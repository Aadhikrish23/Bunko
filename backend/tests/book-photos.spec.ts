import { randomUUID } from 'crypto';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures/auth.fixture';

const SHARED = 'https://example.com/catalogue.jpg';
const MINE = { cover: 'https://example.com/mine-front.jpg', spine: 'https://example.com/mine-spine.jpg', back: 'https://example.com/mine-back.jpg' };

async function secondReader(request: APIRequestContext) {
  const response = await request.post('/api/v1/auth/register', {
    data: { email: `test-${randomUUID()}@example.com`, password: 'correct-horse-battery-staple', displayName: 'Other Reader' },
  });
  const token = (await response.json()).data.accessToken;
  return { headers: { Authorization: `Bearer ${token}` } };
}

// Two readers adding this get the one shared Work row.
function catalogueBook() {
  return { title: `Shared ${randomUUID()}`, authors: ['A. Writer'], coverImageUrl: SHARED, externalSource: 'open-library', externalId: `OL-test-${randomUUID()}` };
}

test.describe('book photos belong to the reader who added them', () => {
  test("one reader's photos are not seen by another", async ({ authedRequest, request }) => {
    const book = catalogueBook();
    const workId = (await (await authedRequest.post('/api/v1/works', { data: book })).json()).data.id;
    const other = await secondReader(request);
    await request.post('/api/v1/works', { data: book, ...other });

    const patched = await authedRequest.patch(`/api/v1/works/${workId}`, {
      data: { coverImageUrl: MINE.cover, spineImageUrl: MINE.spine, backImageUrl: MINE.back },
    });
    expect(patched.status()).toBe(200);
    expect((await patched.json()).data).toMatchObject({ coverImageUrl: MINE.cover, spineImageUrl: MINE.spine, backImageUrl: MINE.back });

    expect((await (await authedRequest.get(`/api/v1/works/${workId}`)).json()).data.ownPhotos).toEqual(['cover', 'spine', 'back']);
    const theirs = (await (await request.get(`/api/v1/works/${workId}`, other)).json()).data;
    // Shared catalogue art is not theirs to remove.
    expect(theirs.ownPhotos).toEqual([]);
    expect(theirs.coverImageUrl).toBe(SHARED);
    expect(theirs.spineImageUrl).not.toBe(MINE.spine);
    expect(theirs.backImageUrl).toBeNull();
  });

  test('removing a photo returns to the shared art', async ({ authedRequest }) => {
    const workId = (await (await authedRequest.post('/api/v1/works', { data: catalogueBook() })).json()).data.id;
    await authedRequest.patch(`/api/v1/works/${workId}`, { data: { coverImageUrl: MINE.cover } });
    const cleared = await authedRequest.patch(`/api/v1/works/${workId}`, { data: { coverImageUrl: null } });
    expect((await cleared.json()).data.coverImageUrl).toBe(SHARED);
  });

  test('an uploaded cover and spine sent when adding a book are private', async ({ authedRequest, request }) => {
    const book = { ...catalogueBook(), coverImageUrl: undefined };
    const added = await authedRequest.post('/api/v1/works', {
      data: { ...book, coverImageUrl: MINE.cover, coverImageSource: 'upload', spineImageUrl: MINE.spine, backImageUrl: MINE.back },
    });
    const mine = (await added.json()).data;
    expect(mine).toMatchObject({ coverImageUrl: MINE.cover, spineImageUrl: MINE.spine, backImageUrl: MINE.back });

    const other = await secondReader(request);
    const theirs = (await (await request.post('/api/v1/works', { data: book, ...other })).json()).data;
    expect(theirs.id).toBe(mine.id);
    expect(theirs.coverImageUrl).not.toBe(MINE.cover);
    expect(theirs.spineImageUrl).not.toBe(MINE.spine);
  });

  test("the journal shows the reader's own cover", async ({ authedRequest }) => {
    const workId = (await (await authedRequest.post('/api/v1/works', { data: catalogueBook() })).json()).data.id;
    await authedRequest.patch(`/api/v1/works/${workId}`, { data: { coverImageUrl: MINE.cover } });
    const editionId = (await (await authedRequest.post('/api/v1/editions', { data: { workId, format: 'EPUB' } })).json()).data.id;
    const copyId = (await (await authedRequest.post('/api/v1/copies', { data: { editionId } })).json()).data.id;
    const sessionId = (await (await authedRequest.post('/api/v1/reading-sessions', { data: { copyId } })).json()).data.id;
    await authedRequest.post(`/api/v1/reading-sessions/${sessionId}/end`, { data: { endPosition: 'ch1' } });

    const entries = (await (await authedRequest.get('/api/v1/journal')).json()).data;
    expect(entries.find((e: { id: string }) => e.id === sessionId).book.coverImageUrl).toBe(MINE.cover);
  });
});
