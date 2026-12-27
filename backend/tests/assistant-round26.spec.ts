import '../src/config/env';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures/auth.fixture';
import { prisma } from '../src/config/prisma';

// Round 26: what a messy, natural message does. Every test checks the database as well as the reply.

async function chat(request: APIRequestContext, message: string): Promise<{ message: string }> {
  const response = await request.post('/api/v1/assistant/chat', { data: { message } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data;
}

async function library(request: APIRequestContext, titles: string[]) {
  const ids: Record<string, string> = {};
  for (const title of titles) {
    const res = await request.post('/api/v1/works', { data: { title, authors: [], coverImageUrl: 'https://example.com/c.jpg' } });
    ids[title] = (await res.json()).data.id;
  }
  return ids;
}

const ratingOf = async (userId: string, workId: string) => (await prisma.review.findUnique({ where: { userId_workId: { userId, workId } } }))?.rating;

test.describe('round 26: natural messages', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('two books, two ratings in one message', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Piranesi', 'Klara and the Sun']);
    await chat(authedRequest, 'finished piranesi and klara and the sun, gave piranesi 5 stars and klara 3');
    expect(await ratingOf(testUser.userId, ids.Piranesi!)).toBe(5);
    expect(await ratingOf(testUser.userId, ids['Klara and the Sun']!)).toBe(3);
  });

  test('"make that 4 stars" rates the book just rated', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Circe']);
    await chat(authedRequest, 'rate circe 5');
    await chat(authedRequest, 'actually make that 4 stars');
    expect(await ratingOf(testUser.userId, ids.Circe!)).toBe(4);
  });

  test('"start reading" sets Reading', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Emma']);
    await chat(authedRequest, 'start reading emma');
    expect((await prisma.userWork.findUnique({ where: { userId_workId: { userId: testUser.userId, workId: ids.Emma! } } }))?.status).toBe('READING');
  });

  test('what the assistant cannot do says where to do it', async ({ authedRequest }) => {
    await library(authedRequest, ['Piranesi']);
    expect((await chat(authedRequest, 'rename space shelf to sci fi faves')).message).toContain('Rename shelf');
    expect((await chat(authedRequest, 'im about halfway through piranesi, on page 120')).message).toContain('your place');
    expect((await chat(authedRequest, 'no spoilers pls but who is the other in piranesi and does he turn out to be bad')).message).toContain('spoiled');
  });
});
