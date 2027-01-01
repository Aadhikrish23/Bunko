import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { Client, Pool } from 'pg';
import manifest from '../../hina.module.json';
import { prisma } from '../src/config/prisma';
import type { AuthInfo, ReadTool, WriteTool } from '../src/hina/contract';
import { createModule } from '../src/hina/index';
import { overview } from '../src/hina/overview';
import { tools } from '../src/hina/tools';
import { scope } from '../src/platform/scope';
import { platform, setPlatform, type Platform } from '../src/platform';
import { updateNote } from '../src/modules/notes/notes.service';
import { upsertReview } from '../src/modules/reviews/reviews.service';

// Hina's tools called the way Hina calls them: propose, confirm, then perhaps undo. Made-up books only.

const HINA = path.resolve(__dirname, '../hina/migrations');
const database = `bunko_hina_tools_${randomUUID().replace(/-/g, '')}`;
let now = () => new Date();
let admin: Client;
let shutdown: () => Promise<void>;

// One database for the file, so its tests stay in one worker.
test.describe.configure({ mode: 'default' });

// createModule swaps in Hina's platform; other test files in this worker need the standalone one back.
let standalone: Platform;

test.beforeAll(async () => {
  await import('../src/standalone/bootstrap');
  standalone = platform();
  admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${database}"`);
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${database}`;
  url.search = '';
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  for (const file of readdirSync(HINA).sort()) await db.query(readFileSync(path.join(HINA, file), 'utf8'));
  await db.end();
  const pool = new Pool({ connectionString: url.toString() });
  // Dropping the database at the end may cut a connection that is still closing.
  pool.on('connect', (client) => client.on('error', () => {}));
  pool.on('error', () => {});
  const module = createModule({
    moduleId: 'bunko',
    config: { BUNKO_CATALOG_LOOKUP: 'off' },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    db: { schema: 'public', pool, forEachWorkspace: async () => {}, createPool: <T>() => pool as T },
    auth: { getAuth: () => person() },
    jobs: { schedule: () => {}, handle: () => {}, enqueue: async () => {} },
    files: { put: async () => {}, get: async () => null, delete: async () => {} },
    clock: () => now(),
  });
  shutdown = async () => {
    await module.onShutdown();
    await pool.end();
  };
});

test.afterAll(async () => {
  await shutdown();
  setPlatform(standalone);
  await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await admin.end();
});

/** Reading or changing a person's data directly, the way Bunko's own screens would. */
const as = <T>(auth: AuthInfo, work: () => PromiseLike<T>) =>
  scope.run({ userId: auth.userId, workspaceId: auth.workspaceId }, async () => await work());

const person = (): AuthInfo => ({ userId: randomUUID(), workspaceId: randomUUID(), roles: [], displayName: 'Ann' });

async function run(auth: AuthInfo, name: string, input: unknown) {
  const tool = tools[name] as WriteTool;
  const { prepared } = await tool.propose({ auth, input });
  const { undoToken } = await tool.confirm({ auth, input, prepared });
  return () => tool.undo!({ auth, undoToken: undoToken! });
}

async function bookFor(auth: AuthInfo, more: Record<string, unknown> = {}) {
  return run(auth, 'bunko.add_to_shelf', { title: 'Made Up Book', ...more });
}

async function state(auth: AuthInfo) {
  const { data } = await (tools['bunko.search_books'] as ReadTool).run({ auth, input: {} });
  return (data as { books: { position: string | null; status: string; rating: number | null; shelf: string | null }[] }).books[0];
}

const changed = { status: 409, code: 'changed_since' };

test('undoing an older progress step keeps the newer page', async () => {
  const ann = person();
  await bookFor(ann);
  await run(ann, 'bunko.set_progress', { title: 'Made Up Book', page: 7 });
  const undo50 = await run(ann, 'bunko.set_progress', { title: 'Made Up Book', page: 50 });
  const undo80 = await run(ann, 'bunko.set_progress', { title: 'Made Up Book', page: 80 });

  await expect(undo50()).rejects.toMatchObject({ ...changed, detail: expect.stringContaining('page 80') });
  expect((await state(ann))?.position).toBe('page 80');

  // Newest first still works all the way down.
  await undo80();
  expect((await state(ann))?.position).toBe('page 50');
  await undo50();
  expect((await state(ann))?.position).toBe('page 7');
});

test('undoing progress keeps a status changed afterwards', async () => {
  const ann = person();
  await bookFor(ann);
  const undo = await run(ann, 'bunko.set_progress', { title: 'Made Up Book', page: 10 });
  await run(ann, 'bunko.set_progress', { title: 'Made Up Book', finished: true });

  await expect(undo()).rejects.toMatchObject(changed);
  expect((await state(ann))?.status).toBe('finished');
});

test('undoing an add keeps a book that has been read or noted since', async () => {
  const ann = person();
  const undoRead = await bookFor(ann);
  await run(ann, 'bunko.set_progress', { title: 'Made Up Book', page: 10 });
  await expect(undoRead()).rejects.toMatchObject(changed);
  expect(await state(ann)).toBeDefined();

  const bo = person();
  const undoNoted = await bookFor(bo);
  await run(bo, 'bunko.add_note', { title: 'Made Up Book', note: 'keep me' });
  await expect(undoNoted()).rejects.toMatchObject(changed);
  expect(await state(bo)).toBeDefined();

  const cy = person();
  await (await bookFor(cy))();
  expect(await state(cy)).toBeUndefined();
});

test('undoing a move keeps a shelf chosen afterwards', async () => {
  const ann = person();
  await bookFor(ann);
  const undo = await bookFor(ann, { shelf: 'First' });
  await bookFor(ann, { shelf: 'Second' });

  await expect(undo()).rejects.toMatchObject(changed);
  expect((await state(ann))?.shelf).toBe('Second');
});

test('undoing an add keeps a new shelf that other books have joined', async () => {
  const ann = person();
  const undo = await bookFor(ann, { shelf: 'Both' });
  await run(ann, 'bunko.add_to_shelf', { title: 'Another Invented One', shelf: 'Both' });

  await undo();
  expect((await state(ann))?.shelf).toBe('Both');
});

test('undoing a rating keeps a newer rating or review', async () => {
  const ann = person();
  await bookFor(ann);
  const undoFour = await run(ann, 'bunko.set_rating', { title: 'Made Up Book', rating: 4 });
  const undoTwo = await run(ann, 'bunko.set_rating', { title: 'Made Up Book', rating: 2 });
  await expect(undoFour()).rejects.toMatchObject(changed);
  expect((await state(ann))?.rating).toBe(2);
  await undoTwo();
  expect((await state(ann))?.rating).toBe(4);

  const bo = person();
  await bookFor(bo);
  const undo = await run(bo, 'bunko.set_rating', { title: 'Made Up Book', rating: 5 });
  const { workId } = await as(bo, () => prisma.userWork.findFirstOrThrow({ where: { userId: bo.userId } }));
  await as(bo, () => upsertReview(bo.userId, workId, { rating: 5, body: 'Written since.', isFavourite: false, rereadIntention: false, metadata: null }));
  await expect(undo()).rejects.toMatchObject(changed);
  expect((await as(bo, () => prisma.review.findFirst({ where: { userId: bo.userId } })))?.body).toBe('Written since.');
});

test('undoing a note keeps one edited since', async () => {
  const ann = person();
  await bookFor(ann);
  const undo = await run(ann, 'bunko.add_note', { title: 'Made Up Book', note: 'first words' });
  const note = await as(ann, () => prisma.note.findFirstOrThrow({ where: { userId: ann.userId } }));
  await as(ann, () => updateNote(ann.userId, note.id, { body: 'better words' }));

  await expect(undo()).rejects.toMatchObject(changed);
  expect((await as(ann, () => prisma.note.findFirst({ where: { userId: ann.userId } })))?.body).toBe('better words');
});

test('no example phrase for searching needs a search word', () => {
  const search = manifest.tools.find((tool) => tool.name === 'bunko.search_books')!;
  expect(search.examples).toEqual(['show my books', 'which books am I reading', 'what is on my want to read list']);
});

test('an empty library offers no button that cannot work', async () => {
  const card = await overview({ auth: person() });
  expect(card.headline).toBe('Your shelves are empty');
  expect(card.actions ?? []).toEqual([]);
});

test('set_progress with only a title says what is missing', async () => {
  const propose = (tools['bunko.set_progress'] as WriteTool).propose({ auth: person(), input: { title: 'Made Up Book' } });
  await expect(propose).rejects.toMatchObject({ status: 400, detail: 'Say the page or chapter you are on, or that you finished it.' });
});

test("recent activity counts back from Hina's clock", async () => {
  const ann = person();
  await bookFor(ann);
  const lately = () => (tools['bunko.recent_activity'] as ReadTool).run({ auth: ann, input: { days: 30 } });
  now = () => new Date('2099-01-01T00:00:00Z');
  try {
    expect((await lately()).data).toEqual({ events: [] });
  } finally {
    now = () => new Date();
  }
});

test('the read tools give the stored cover and page count, and leave out what is not there', async () => {
  const ann = person();
  const COVER = 'https://covers.openlibrary.org/b/id/1-M.jpg';
  const held: Record<string, { coverImageUrl?: string; pageCount?: number }> = {
    'Covered Volume': { coverImageUrl: COVER, pageCount: 412 },
    'Insecure Volume': { coverImageUrl: 'http://covers.openlibrary.org/b/id/2-M.jpg' },
    // The reader's own photo is served by Bunko itself, not from an https address.
    'Photographed Volume': { coverImageUrl: '/m/bunko/media/public/covers/a/b.jpg' },
    'Bare Volume': {},
  };
  for (const [title, data] of Object.entries(held)) {
    await run(ann, 'bunko.add_to_shelf', { title });
    await as(ann, async () => {
      const { workId } = await prisma.userWork.findFirstOrThrow({ where: { userId: ann.userId, work: { title } } });
      await prisma.work.update({ where: { id: workId }, data });
    });
  }
  const read = async (name: string, input: object = {}) => (await (tools[name] as ReadTool).run({ auth: ann, input })).data;
  const byTitle = (rows: { title: string }[], field: string) =>
    Object.fromEntries(rows.map((row) => [row.title, field in row ? (row as Record<string, unknown>)[field] : 'none']));
  const covers = { 'Covered Volume': COVER, 'Insecure Volume': 'none', 'Photographed Volume': 'none', 'Bare Volume': 'none' };

  const { books } = (await read('bunko.search_books')) as { books: { title: string }[] };
  expect(byTitle(books, 'cover')).toEqual(covers);
  expect(byTitle(books, 'pages')).toEqual({ 'Covered Volume': 412, 'Insecure Volume': 'none', 'Photographed Volume': 'none', 'Bare Volume': 'none' });
  const { suggestions } = (await read('bunko.suggest_next', { limit: 10 })) as { suggestions: { title: string }[] };
  expect(byTitle(suggestions, 'cover')).toEqual(covers);
  const { events } = (await read('bunko.recent_activity')) as { events: { title: string }[] };
  expect(byTitle(events, 'cover')).toEqual(covers);
});

test('recent activity keeps the cover of a book taken off the shelves', async () => {
  const ann = person();
  await run(ann, 'bunko.add_to_shelf', { title: 'Departed Volume' });
  await run(ann, 'bunko.add_note', { title: 'Departed Volume', note: 'gone soon' });
  await as(ann, async () => {
    const { workId } = await prisma.userWork.findFirstOrThrow({ where: { userId: ann.userId } });
    await prisma.work.update({ where: { id: workId }, data: { coverImageUrl: 'https://covers.openlibrary.org/b/id/3-M.jpg' } });
  });
  await run(ann, 'bunko.remove_book', { title: 'Departed Volume' });
  const { data } = await (tools['bunko.recent_activity'] as ReadTool).run({ auth: ann, input: {} });
  expect((data as { events: object[] }).events).toEqual([
    expect.objectContaining({ title: 'Departed Volume', what: 'noted', cover: 'https://covers.openlibrary.org/b/id/3-M.jpg' }),
  ]);
});
