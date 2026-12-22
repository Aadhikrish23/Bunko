import { test, expect } from './fixtures/auth.fixture';
import type { APIRequestContext } from '@playwright/test';

// Reading a book again must not erase when it was first finished, and an edition added by mistake can be removed
// (never one that carries reading history, SRS §6.4).

async function addBook(api: APIRequestContext): Promise<string> {
  const work = await api.post('/api/v1/works', { data: { title: `Twice Read ${Date.now()}`, coverImageUrl: 'https://example.com/c.jpg' } });
  return (await work.json()).data.id;
}
const get = async (api: APIRequestContext, workId: string) => (await (await api.get(`/api/v1/works/${workId}`)).json()).data;

test('reading a finished book again keeps the earlier finish date', async ({ authedRequest }) => {
  const workId = await addBook(authedRequest);
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED', finishedAt: '2025-03-01T00:00:00.000Z' } });
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'READING' } });

  let book = await get(authedRequest, workId);
  expect(book.finishedAt).toBeNull();
  expect(book.earlierFinishes).toEqual(['2025-03-01T00:00:00.000Z']);

  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED' } });
  book = await get(authedRequest, workId);
  expect(book.finishedAt).not.toBeNull();
  expect(book.earlierFinishes).toEqual(['2025-03-01T00:00:00.000Z']);
});

test('a finish marked by mistake and taken back is not remembered', async ({ authedRequest }) => {
  const workId = await addBook(authedRequest);
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED' } });
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'READING' } });
  expect((await get(authedRequest, workId)).earlierFinishes).toEqual([]);
});

async function addCopy(api: APIRequestContext, workId: string) {
  const editionId = (await (await api.post('/api/v1/editions', { data: { workId, format: 'PHYSICAL' } })).json()).data.id;
  const copyId = (await (await api.post('/api/v1/copies', { data: { editionId } })).json()).data.id;
  return { editionId, copyId };
}

test('an unread edition can be removed', async ({ authedRequest }) => {
  const workId = await addBook(authedRequest);
  const { editionId } = await addCopy(authedRequest, workId);
  expect((await authedRequest.delete(`/api/v1/editions/${editionId}`)).status()).toBe(204);
  expect((await get(authedRequest, workId)).editions).toEqual([]);
});

test('an edition with reading history stays', async ({ authedRequest }) => {
  const workId = await addBook(authedRequest);
  const { editionId, copyId } = await addCopy(authedRequest, workId);
  await authedRequest.post(`/api/v1/works/${workId}/notes`, { data: { scope: 'BOOK', body: 'a book note' } });
  await authedRequest.post('/api/v1/reading-sessions', { data: { copyId } });

  const refused = await authedRequest.delete(`/api/v1/editions/${editionId}`);
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error.message).toContain('history');
  expect((await get(authedRequest, workId)).editions).toHaveLength(1);
});

test('nobody else can remove an edition', async ({ authedRequest, request }) => {
  const workId = await addBook(authedRequest);
  const { editionId } = await addCopy(authedRequest, workId);
  expect((await request.delete(`/api/v1/editions/${editionId}`)).status()).toBe(401);
  const email = `other-${Date.now()}@example.com`;
  const other = await request.post('/api/v1/auth/register', { data: { email, password: 'Password123!', displayName: 'Other' } });
  const token = (await other.json()).data.accessToken;
  const theirs = await request.delete(`/api/v1/editions/${editionId}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(theirs.status()).toBe(404);
});
