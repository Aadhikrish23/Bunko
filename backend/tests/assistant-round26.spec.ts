import '../src/config/env';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures/auth.fixture';
import { prisma } from '../src/config/prisma';
import { pickExcerpts } from '../src/modules/ai/spoiler-answer.service';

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

// A test that adds a book the reader doesn't own needs the real catalogues; with none reachable it is skipped, not failed.
async function needCatalogue(request: APIRequestContext, title: string) {
  const res = await request.get('/api/v1/metadata/search', { params: { q: title }, timeout: 40_000 }).catch(() => null);
  const found = res && res.ok() ? ((await res.json()).data as unknown[]).length : 0;
  test.skip(found === 0, 'the book catalogues are not reachable from here');
}

const ratingOf = async (userId: string, workId: string) => (await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: userId, userId, workId } } }))?.rating;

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
    expect((await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Emma! } } }))?.status).toBe('READING');
  });

  test('what the assistant cannot do says where to do it', async ({ authedRequest }) => {
    await library(authedRequest, ['Piranesi']);
    expect((await chat(authedRequest, 'rename space shelf to sci fi faves')).message).toContain('Rename shelf');
    expect((await chat(authedRequest, 'im about halfway through piranesi, on page 120')).message).toContain('your place');
    expect((await chat(authedRequest, 'no spoilers pls but who is the other in piranesi and does he turn out to be bad')).message).toContain('book-text setting');
  });
});

test.describe('round 27: lists, labels and questions', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('a review typed with its rating keeps just the words', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Emma']);
    await chat(authedRequest, 'review emma 4 stars: witty and sharper than i remembered');
    const review = await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Emma! } } });
    expect(review).toMatchObject({ rating: 4, body: 'witty and sharper than i remembered' });
    await chat(authedRequest, 'gave emma 5 stars, review: even better the second time');
    const again = await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Emma! } } });
    expect(again?.body === 'even better the second time' || again?.body === 'witty and sharper than i remembered').toBe(true);
  });

  test('which books got which rating', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune', 'Circe', 'Emma']);
    await chat(authedRequest, 'rate dune 5');
    await chat(authedRequest, 'rate circe 4');
    await chat(authedRequest, 'rate emma 2');
    expect((await chat(authedRequest, 'which books did i give 5 stars?')).message).toContain('Dune');
    const high = (await chat(authedRequest, 'what have i rated 4 or higher?')).message;
    expect(high).toContain('Dune');
    expect(high).toContain('Circe');
    expect(high).not.toContain('Emma');
  });

  test('vague follow-ups, account and undo-more asks get a straight answer', async ({ authedRequest }) => {
    expect((await chat(authedRequest, 'and the other one too')).message).toContain('Which book');
    expect((await chat(authedRequest, 'undo that too')).message).toContain('latest change');
    expect((await chat(authedRequest, 'delete my account')).message).toContain('Settings');
  });
});

test.describe('round 28: questions, ratings over 5, review with stars', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('both halves of a two-part question are answered', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune', 'Circe']);
    await chat(authedRequest, 'rate dune 5');
    await chat(authedRequest, 'rate circe 3');
    const reply = (await chat(authedRequest, 'how many books do i have and whats my average rating')).message;
    expect(reply).toContain('2 books');
    expect(reply).toContain('4.0');
  });

  test('"rate dune 10 stars" asks instead of picking 5', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune']);
    const reply = (await chat(authedRequest, 'rate dune 10 stars')).message;
    expect(reply).toContain('1 to 5');
  });

  test('a review that ends with its stars keeps the words and the rating', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Piranesi']);
    await chat(authedRequest, "review for piranesi: the house felt like a character and i cried at the ending, 5 stars. DNF'd? no never");
    const review = await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Piranesi! } } });
    expect(review).toMatchObject({ rating: 5, body: 'the house felt like a character and i cried at the ending' });
  });
});

test.describe('round 28: an offer waits out an unrelated question', () => {
  test('"yes" still finishes the book after a question in between', async ({ authedRequest, testUser }) => {
    test.setTimeout(120000);
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
    const ids = await library(authedRequest, ['Dune']);
    await chat(authedRequest, 'start reading dune');
    const offer = (await chat(authedRequest, 'rate dune 4')).message;
    expect(offer).toContain('Finished');
    await chat(authedRequest, 'what am i reading right now?');
    await chat(authedRequest, 'yes please');
    const row = await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Dune! } } });
    expect(row?.status).toBe('FINISHED');
  });
});

test.describe('round 29: spoiler-aware answers', () => {
  const unit = (label: string, text: string) => ({ structuralId: label, label, text }) as never;

  test('only the chapters handed in are used, and the question picks the relevant ones', () => {
    const filler = 'The corridor was long and quiet and the tide came in. '.repeat(120);
    const read = [unit('Chapter 1', `${filler}`), unit('Chapter 2', `The Other left a note about the statues. ${filler}`), unit('Chapter 3', filler), unit('Chapter 4', filler), unit('Chapter 5', filler)];
    const picked = pickExcerpts(read, 'who is the Other', 9000);
    expect(picked).toContain('[Chapter 2]');
    expect(picked).toContain('[Chapter 5]');
    expect(picked.length).toBeLessThan(13_000);
    expect(pickExcerpts(read.slice(0, 2), 'anything', 100_000)).not.toContain('Chapter 3');
  });

  test('without a digital copy the answer says why, and nothing is guessed', async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: true } });
    await library(authedRequest, ['Piranesi']);
    const reply = (await chat(authedRequest, 'who is the other in piranesi, does he turn out to be bad')).message;
    expect(reply).toContain('digital copy');
  });
});

test.describe('round 30: shelves, editions, progress with a question, undo wording', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('"put it on a shelf" asks which one instead of making a shelf called A', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Dune']);
    const reply = (await chat(authedRequest, 'put it on a shelf')).message;
    expect(reply).toContain('make a shelf called');
    expect(await prisma.shelf.count({ where: { userId: testUser.userId } })).toBe(0);
  });

  test('"thats the wrong edition of emma" says how to fix it', async ({ authedRequest }) => {
    await library(authedRequest, ['Emma']);
    const reply = (await chat(authedRequest, 'thats the wrong edition of emma, can you swap it')).message;
    expect(reply).toContain('Emma');
    expect(reply).toContain('author');
  });

  test('a progress line with a question in it is answered as a question', async ({ authedRequest }) => {
    await library(authedRequest, ['Piranesi']);
    const reply = (await chat(authedRequest, 'im halfway through piranesi, whats going on with the statues? dont spoil')).message;
    expect(reply).not.toContain('record how far');
  });

  test('undo of a rating alone does not claim a review', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune']);
    await chat(authedRequest, 'rate dune 4');
    const reply = (await chat(authedRequest, 'undo')).message;
    expect(reply).toContain('removed the rating');
    expect(reply).not.toContain('and review');
  });
});

test.describe('round 31: an open rating question, where to buy', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('a bare "5" after "rate dune 10 stars" still rates Dune, even after another question', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['Dune', 'Piranesi']);
    const ask = (await chat(authedRequest, 'rate dune 10 stars')).message;
    expect(ask).toContain('Which would you like');
    await chat(authedRequest, 'who wrote piranesi?');
    const reply = (await chat(authedRequest, '5')).message;
    expect(reply).toContain('rated Dune 5 stars');
    const review = await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids.Dune! } } });
    expect(review?.rating).toBe(5);
  });

  test('"where can i buy dune" points at the Get a copy links', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune']);
    const reply = (await chat(authedRequest, 'where can i buy dune?')).message;
    expect(reply).toContain('Get a copy');
    expect(reply).toContain('Bookshop.org');
  });

  test('a book not in the library is added first', async ({ authedRequest }) => {
    const reply = (await chat(authedRequest, 'where can i buy the left hand of darkness')).message;
    expect(reply).toContain('Add ');
    expect(reply).toContain('Get a copy');
  });
});

test.describe('round 32: no made-up rating, add-as-status, empty list', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('"rate the stand" with no number asks how many stars, and a bare "4" then answers it', async ({ authedRequest, testUser }) => {
    const ids = await library(authedRequest, ['The Stand']);
    const ask = (await chat(authedRequest, 'rate the stand')).message;
    expect(ask).toContain('What would you like to rate');
    expect(await prisma.review.count({ where: { userId: testUser.userId } })).toBe(0);
    const done = (await chat(authedRequest, '4')).message;
    expect(done).toContain('rated The Stand 4 stars');
    const row = await prisma.review.findUnique({ where: { workspaceId_userId_workId: { workspaceId: testUser.userId, userId: testUser.userId, workId: ids['The Stand']! } } });
    expect(row?.rating).toBe(4);
  });

  test('"i want to rate circe" asks instead of rating', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Circe']);
    const reply = (await chat(authedRequest, 'i want to rate circe')).message;
    expect(reply).toContain('What would you like to rate');
    expect(await prisma.review.count({ where: { userId: testUser.userId } })).toBe(0);
  });

  test('"add circe as finished" adds it as finished, and the rest of a long message is not dropped', async ({ authedRequest, testUser }) => {
    await needCatalogue(authedRequest, 'Circe');
    await library(authedRequest, ['Dune']);
    await chat(authedRequest, 'add circe as finished, and rate dune 4');
    const circe = await prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: { contains: 'Circe' } } } });
    expect(circe?.status).toBe('FINISHED');
    const dune = await prisma.review.findFirst({ where: { userId: testUser.userId, work: { title: 'Dune' } } });
    expect(dune?.rating).toBe(4);
  });

  test('with an empty Want to Read list the reply says so and points somewhere', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune']);
    await chat(authedRequest, 'finished dune');
    const reply = (await chat(authedRequest, "i'm in a slump, any ideas what to read?")).message;
    expect(reply).not.toContain('here are ideas from your taste instead');
  });
});

test.describe('round 33: want-to-read phrasing, two starts, slump, rating an unowned book', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('"add the hobbit to my want to read" adds it as Want to Read', async ({ authedRequest, testUser }) => {
    await needCatalogue(authedRequest, 'The Hobbit');
    await chat(authedRequest, 'add the hobbit to my want to read');
    const row = await prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: { contains: 'Hobbit' } } } });
    expect(row?.status).toBe('WANT_TO_READ');
  });

  test('"i started the stand and i started piranesi" starts both', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['The Stand', 'Piranesi']);
    await chat(authedRequest, 'i started the stand and i started piranesi');
    const rows = await prisma.userWork.findMany({ where: { userId: testUser.userId }, include: { work: true } });
    expect(rows.map((r) => r.status)).toEqual(['READING', 'READING']);
  });

  test('"i finished circe and im reading dune" does both', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Circe', 'Dune']);
    await chat(authedRequest, 'i finished circe and im reading dune');
    const by = async (title: string) => (await prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title } } }))?.status;
    expect(await by('Circe')).toBe('FINISHED');
    expect(await by('Dune')).toBe('READING');
  });

  test('a slump message gets a recommendation from the list, not a canned library summary', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune', 'Piranesi']);
    const reply = (await chat(authedRequest, "ugh i'm in such a slump, nothing grabs me. any ideas?")).message;
    expect(reply).not.toContain("I'm not sure how to answer");
    expect(reply).not.toContain('slump and ideas');
    expect(reply).toMatch(/Dune|Piranesi|Want to Read/);
  });

  test('"i want to rate piranesi" for a book not in the library adds nothing', async ({ authedRequest, testUser }) => {
    const reply = (await chat(authedRequest, 'i want to rate piranesi')).message;
    expect(reply).toContain("isn't in your library");
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(0);
  });
});

test.describe('round 34: titles with "and", dnf, typos, rating an unowned book', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('"add klara and the sun as want to read" adds one book as Want to Read', async ({ authedRequest, testUser }) => {
    await needCatalogue(authedRequest, 'Klara and the Sun');
    await chat(authedRequest, 'add klara and the sun as want to read');
    const rows = await prisma.userWork.findMany({ where: { userId: testUser.userId }, include: { work: true } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.work.title).toMatch(/Klara/);
    expect(rows[0]!.status).toBe('WANT_TO_READ');
  });

  test('"dnf\'d X lol" marks it did-not-finish', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['The Name of the Wind']);
    await chat(authedRequest, "dnf'd the name of the wind lol");
    const row = await prisma.userWork.findFirst({ where: { userId: testUser.userId } });
    expect(row?.status).toBe('DID_NOT_FINISH');
  });

  test('"just finsihed circe, loved it 5 stars, and im starting dune" does all three', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Circe', 'Dune']);
    await chat(authedRequest, 'just finsihed circe, loved it 5 stars, and im starting dune');
    const by = async (title: string) => prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title } } });
    expect((await by('Circe'))?.status).toBe('FINISHED');
    const circe = await by('Circe');
    expect(await ratingOf(testUser.userId, circe!.workId)).toBe(5);
    expect((await by('Dune'))?.status).toBe('READING');
  });

  test('"rate dune 4 stars" for a book not in the library asks instead of adding', async ({ authedRequest, testUser }) => {
    const reply = (await chat(authedRequest, 'rate dune 4 stars')).message;
    expect(reply).toContain("isn't in your library");
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(0);
  });
});

test.describe('round 35: several books in one messy message', () => {
  test.beforeEach(async ({ authedRequest }) => {
    await authedRequest.put('/api/v1/ai/consent', { data: { semanticSearch: true, generative: true, translation: false } });
  });

  test('status, stars and a want-to-read in one message all land', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Klara and the Sun', 'Pride and Prejudice', 'The Left Hand of Darkness']);
    const reply = await chat(authedRequest, 'finsihed klara and the sun, loved it 5 stars. also reading pride and prejudice rn and want to read the left hand of darkness');
    const by = async (title: string) => prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: { contains: title } } } });
    const klara = await by('Klara');
    expect(klara?.status, reply.message).toBe('FINISHED');
    expect(await ratingOf(testUser.userId, klara!.workId)).toBe(5);
    expect((await by('Pride and Prejudice'))?.status).toBe('READING');
    expect((await by('Left Hand'))?.status).toBe('WANT_TO_READ');
  });

  test('stars in brackets, a start and a want-to-read in one message', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['The Hobbit', 'Circe', 'The Name of the Wind']);
    await chat(authedRequest, 'finished the hobbit (4 stars) and started circe, also want to read the name of the wind');
    const by = async (title: string) => prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: { contains: title } } } });
    const hobbit = await by('Hobbit');
    expect(hobbit?.status).toBe('FINISHED');
    expect(await ratingOf(testUser.userId, hobbit!.workId)).toBe(4);
    expect((await by('Circe'))?.status).toBe('READING');
    expect((await by('Name of the Wind'))?.status).toBe('WANT_TO_READ');
  });

  test('a dnf clause is its own command, not the review of the book before it', async ({ authedRequest, testUser }) => {
    await library(authedRequest, ['Dune', 'Circe', 'Piranesi', 'Project Hail Mary']);
    const reply = await chat(authedRequest, "finsihed dune 5 stars, dnf'd circe, and i wanna read piranesi and project hail mary");
    const by = async (title: string) => prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: { contains: title } } } });
    const dune = await by('Dune');
    expect(dune?.status, reply.message).toBe('FINISHED');
    expect(await ratingOf(testUser.userId, dune!.workId)).toBe(5);
    expect((await prisma.review.findFirst({ where: { userId: testUser.userId, workId: dune!.workId } }))?.body ?? '').not.toMatch(/dnf/i);
    expect((await by('Circe'))?.status, reply.message).toBe('DID_NOT_FINISH');
    expect((await by('Piranesi'))?.status).toBe('WANT_TO_READ');
    expect((await by('Hail Mary'))?.status).toBe('WANT_TO_READ');
    expect(reply.message).not.toMatch(/Hail Mary[^.]*Finished/i);
  });

  test('a slump message does not call "reading" a mood', async ({ authedRequest }) => {
    await library(authedRequest, ['Dune', 'Piranesi']);
    const reply = (await chat(authedRequest, 'im in a reading slump, what should i read next?')).message;
    expect(reply).not.toMatch(/described as (?:reading|slump)/);
  });
});
