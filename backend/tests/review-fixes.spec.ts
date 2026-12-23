import { test, expect } from './fixtures/auth.fixture';
import type { APIRequestContext } from '@playwright/test';
import { deleteWork, updateWork, getWork } from '../src/modules/library/library.service';
import { rememberChange, snapshotBefore, undoLastChange } from '../src/modules/assistant/domains/books/pipeline/undo';
import { BookIntent } from '../src/modules/assistant/domains/books/intent/BookIntent';
import { IntentTargetType } from '../src/modules/assistant/intent/IntentTargetType';

// Faults a review of the branch found: a reader's own details, dates and editions must survive.

const post = async (api: APIRequestContext, url: string, data: object) => (await api.post(url, { data })).json();
const get = async (api: APIRequestContext, workId: string) => (await (await api.get(`/api/v1/works/${workId}`)).json()).data;
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function addBook(api: APIRequestContext, extra: object = {}): Promise<string> {
  return (await post(api, '/api/v1/works', { title: `Plain ${stamp()}`, coverImageUrl: 'https://example.com/c.jpg', ...extra })).data.id;
}

for (const step of ['remove', 'status'] as const) {
  test(`undoing a ${step} of a renamed book brings back the reader's own details`, async ({ authedRequest, testUser }) => {
    const workId = await addBook(authedRequest);
    const title = `Zanzibar Nights ${stamp()}`;
    await authedRequest.patch(`/api/v1/works/${workId}`, { data: { details: { title, seriesPosition: 3 } } });
    const { userId } = testUser;
    const type = step === 'remove' ? BookIntent.RemoveBook : BookIntent.SetStatus;
    const snapshot = await snapshotBefore(userId, { intents: [{ type, targets: [{ type: IntentTargetType.Book, name: title }] }] } as never);
    if (step === 'remove') await deleteWork(userId, workId);
    else await updateWork(userId, workId, { status: 'READING' });
    rememberChange(userId, snapshot!);
    await undoLastChange(userId);

    const book = await getWork(userId, workId);
    expect(book.title).toBe(title);
    expect(book.status).toBe('WANT_TO_READ');
  });
}

test('adding a catalogue book already owned changes neither its status nor its finish date', async ({ authedRequest }) => {
  const id = stamp();
  const entry = { title: `Owned ${id}`, authors: [], externalSource: 'open-library', externalId: id };
  const workId = await addBook(authedRequest, entry);
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED', finishedAt: '2024-05-01T00:00:00.000Z' } });

  for (const again of [{ status: 'FINISHED', finishedAt: null }, { status: 'READING' }]) {
    const body = await post(authedRequest, '/api/v1/works', { ...entry, ...again });
    expect(body.data).toMatchObject({ alreadyInLibrary: true, status: 'FINISHED', finishedAt: '2024-05-01T00:00:00.000Z' });
  }
});

test('a finish recorded by mistake can be removed', async ({ authedRequest }) => {
  const workId = await addBook(authedRequest);
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED', finishedAt: '2019-01-01T00:00:00.000Z' } });
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'READING' } });
  await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED' } });
  const response = await authedRequest.patch(`/api/v1/works/${workId}`, { data: { removeEarlierFinish: '2019-01-01T00:00:00.000Z' } });
  expect(response.status()).toBe(200);
  expect((await get(authedRequest, workId)).earlierFinishes).toEqual([]);
});

test("another reader's unfinished edition is neither shown nor removable", async ({ authedRequest, playwright }) => {
  const workId = await addBook(authedRequest);
  const editionId = (await post(authedRequest, '/api/v1/editions', { workId, format: 'PHYSICAL' })).data.id;

  const anonymous = await playwright.request.newContext({ baseURL: process.env.API_BASE_URL ?? 'http://localhost:3000' });
  const joined = await post(anonymous, '/api/v1/auth/register', { email: `b-${stamp()}@example.com`, password: 'correct-horse-battery-staple', displayName: 'B' });
  const other = await playwright.request.newContext({
    baseURL: process.env.API_BASE_URL ?? 'http://localhost:3000',
    extraHTTPHeaders: { Authorization: `Bearer ${joined.data.accessToken}` },
  });
  await post(other, '/api/v1/works', { workId });

  expect((await get(other, workId)).editions).toEqual([]);
  expect((await other.delete(`/api/v1/editions/${editionId}`)).status()).toBe(404);
  expect((await get(authedRequest, workId)).editions).toHaveLength(1);
});
