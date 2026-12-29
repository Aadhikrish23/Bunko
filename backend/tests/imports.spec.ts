import '../src/config/env';
import { test, expect } from './fixtures/auth.fixture';
import { prisma } from '../src/config/prisma';
import { parseCsv, parseGoodreadsCsv, shelfName, splitSeries } from '../src/modules/imports/goodreads.parser';
import { groupByBook, parseClippings, splitTitleLine } from '../src/modules/imports/kindle.parser';
import { buildBuyLinks } from '../src/modules/library/buy-links';

// Goodreads ids are global to a book: parallel workers must not share them, or they meet each other's works.
const RUN = Math.floor(Math.random() * 8e8) + 1e8;

const CSV = [
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review',
  '234225,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank",,="0441013597",="9780441013595",5,4.27,Ace,Paperback,604,2005,1965,2023/05/14,2023/01/02,favorites,favorites (#1),read,"A masterpiece.<br/>Read it twice, ""twice""."',
  '1,"The Road",Cormac McCarthy,"McCarthy, Cormac",,="",="",0,3.9,Vintage,Paperback,287,2007,2006,,2023/02/01,,,to-read,',
  '2,Piranesi,Susanna Clarke,"Clarke, Susanna",,="",="",4,4.2,Bloomsbury,Hardcover,272,2020,2020,,2023/02/03,dnf,dnf (#1),read,',
  '3,Circe,Madeline Miller,"Miller, Madeline",,="",="",0,4.3,Little Brown,Hardcover,393,2018,2018,,2023/02/04,,,currently-reading,',
].join('\r\n').replace(/^234225,/m, `${RUN},`).replace(/^1,/m, `${RUN + 1},`).replace(/^2,/m, `${RUN + 2},`).replace(/^3,/m, `${RUN + 3},`);

test.describe('Goodreads library export', () => {
  test('quoted fields keep commas, quotes and line breaks', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  });

  test('series are split off the title; plain parentheses stay', () => {
    expect(splitSeries('Dune (Dune, #1)')).toEqual({ title: 'Dune', seriesName: 'Dune' });
    expect(splitSeries('Dune (Chronicles of Dune #1)')).toEqual({ title: 'Dune', seriesName: 'Chronicles of Dune' });
    expect(splitSeries('Ulysses (Annotated)')).toEqual({ title: 'Ulysses (Annotated)', seriesName: null });
  });

  test('shelves become statuses; rating, date and review are kept', () => {
    const books = parseGoodreadsCsv(CSV);
    expect(books.map((b) => [b.title, b.status])).toEqual([
      ['Dune', 'FINISHED'],
      ['The Road', 'WANT_TO_READ'],
      ['Piranesi', 'DID_NOT_FINISH'],
      ['Circe', 'READING'],
    ]);
    expect(books[0]).toMatchObject({ rating: 5, finishedAt: '2023-05-14T00:00:00.000Z', seriesName: 'Dune', firstPublishYear: 1965, pageCount: 604 });
    expect(books[0]!.review).toBe('A masterpiece.\nRead it twice, "twice".');
    expect(books[1]!.rating).toBeNull(); // 0 means unrated
  });

  test('a file that is not a Goodreads export is refused', () => {
    expect(() => parseGoodreadsCsv('name,age\nx,1')).toThrow(/Goodreads/);
  });

  test('preview changes nothing; import adds books with status, rating and review, and skips what is already there', async ({ authedRequest, testUser }) => {
    const preview = await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV } });
    expect(preview.status()).toBe(200);
    expect((await preview.json()).data).toMatchObject({ total: 4, newBooks: 4, alreadyInLibrary: 0, rated: 2 });
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(0);

    const done = await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV, commit: true } });
    expect((await done.json()).data).toMatchObject({ added: 4, failed: 0 });
    const dune = await prisma.userWork.findFirst({ where: { userId: testUser.userId, work: { title: 'Dune' } } });
    expect(dune?.status).toBe('FINISHED');
    expect(dune?.finishedAt?.toISOString()).toBe('2023-05-14T00:00:00.000Z');
    const review = await prisma.review.findFirst({ where: { userId: testUser.userId, work: { title: 'Dune' } } });
    expect(review).toMatchObject({ rating: 5 });
    expect(review?.body).toContain('masterpiece');

    const again = await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV, commit: true } });
    expect((await again.json()).data).toMatchObject({ newBooks: 0, alreadyInLibrary: 4, added: 0 });
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(4);
  });

  test('your own Goodreads shelves become shelves; Goodreads\'s own do not', async ({ authedRequest, testUser }) => {
    const books = parseGoodreadsCsv(CSV);
    expect(books.map((b) => b.shelf)).toEqual(['Favorites', null, null, null]);
    expect(shelfName('sci-fi-favourites')).toBe('Sci fi favourites');
    expect(shelfName('to-read')).toBeNull();

    const preview = (await (await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV } })).json()).data;
    expect(preview.shelves).toEqual(['Favorites']);
    await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV, commit: true } });
    const shelf = await prisma.shelf.findFirst({ where: { userId: testUser.userId, name: 'Favorites' }, include: { works: true } });
    expect(shelf?.works.length).toBe(1);
  });

  test('"Undo this import" takes back exactly what the import added', async ({ authedRequest, testUser }) => {
    const mine = (await authedRequest.post('/api/v1/works', { data: { title: 'My Own Book', authors: ['Someone'] } })).ok();
    expect(mine).toBe(true);
    await authedRequest.post('/api/v1/imports/goodreads', { data: { csv: CSV, commit: true } });
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(5);
    expect(((await (await authedRequest.get('/api/v1/imports/last')).json()).data.last).kind).toBe('goodreads');

    const undone = (await (await authedRequest.post('/api/v1/imports/undo')).json()).data;
    expect(undone.booksRemoved).toBe(4);
    const left = await prisma.userWork.findMany({ where: { userId: testUser.userId }, include: { work: true } });
    expect(left.map((l) => l.work.title)).toEqual(['My Own Book']);
    expect(await prisma.review.count({ where: { userId: testUser.userId } })).toBe(0);
    expect(await prisma.shelf.count({ where: { userId: testUser.userId, name: 'Favorites' } })).toBe(0);
    // Nothing more to undo.
    expect((await authedRequest.post('/api/v1/imports/undo')).status()).toBe(404);
  });

  test('a Kindle import can be undone too, notes only', async ({ authedRequest, testUser }) => {
    await authedRequest.post('/api/v1/works', { data: { title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] } });
    await authedRequest.post('/api/v1/imports/kindle', { data: { clippings: CLIPPINGS, commit: true } });
    expect(await prisma.note.count({ where: { userId: testUser.userId } })).toBe(1);
    const undone = (await (await authedRequest.post('/api/v1/imports/undo')).json()).data;
    expect(undone).toMatchObject({ booksRemoved: 0, notesRemoved: 1 });
    expect(await prisma.note.count({ where: { userId: testUser.userId } })).toBe(0);
    expect(await prisma.userWork.count({ where: { userId: testUser.userId } })).toBe(1);
  });

  test('needs a signed-in reader', async ({ request }) => {
    expect((await request.post('/api/v1/imports/goodreads', { data: { csv: CSV } })).status()).toBe(401);
  });
});

const CLIPPINGS = [
  'The Left Hand of Darkness (Le Guin, Ursula K.)',
  '- Your Highlight on page 12 | Location 183-185 | Added on Sunday, 1 January 2023 10:00:00',
  '',
  'The only thing that makes life possible is permanent, intolerable uncertainty.',
  '==========',
  'The Left Hand of Darkness (Le Guin, Ursula K.)',
  '- Your Note on page 12 | Location 184 | Added on Sunday, 1 January 2023 10:01:00',
  '',
  'Uncertainty as a theme',
  '==========',
  'The Left Hand of Darkness (Le Guin, Ursula K.)',
  '- Your Bookmark on page 20 | Location 300 | Added on Sunday, 1 January 2023 10:05:00',
  '',
  '',
  '==========',
  'Dracula (Bram Stoker)',
  '- Your Highlight on Location 50-51 | Added on Monday, 2 January 2023 09:00:00',
  '',
  'There is a strange charm about the night.',
  '==========',
  '',
].join('\r\n');

test.describe('Kindle My Clippings.txt', () => {
  test('title and author lines', () => {
    expect(splitTitleLine('Dracula (Bram Stoker)')).toEqual({ title: 'Dracula', author: 'Bram Stoker' });
    expect(splitTitleLine('Dune (Dune Chronicles, Book 1)')).toEqual({ title: 'Dune (Dune Chronicles, Book 1)', author: null });
    expect(splitTitleLine('Untitled document')).toEqual({ title: 'Untitled document', author: null });
  });

  test('bookmarks are dropped and a note joins the highlight it sits on', () => {
    const books = groupByBook(parseClippings(CLIPPINGS));
    expect(books.map((b) => [b.title, b.clippings.length])).toEqual([['The Left Hand of Darkness', 1], ['Dracula', 1]]);
    expect(books[0]!.clippings[0]!.text).toContain('My note: Uncertainty as a theme');
    expect(books[0]!.clippings[0]!.location).toBe('183-185');
  });

  test('preview lists books; import adds notes to matching books only, and never twice', async ({ authedRequest, testUser }) => {
    await authedRequest.post('/api/v1/works', { data: { title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] } });
    const preview = (await (await authedRequest.post('/api/v1/imports/kindle', { data: { clippings: CLIPPINGS } })).json()).data;
    expect(preview.highlights).toBe(2);
    expect(preview.books.map((b: { inLibrary: boolean }) => b.inLibrary)).toEqual([true, false]);

    const done = (await (await authedRequest.post('/api/v1/imports/kindle', { data: { clippings: CLIPPINGS, commit: true } })).json()).data;
    expect(done).toMatchObject({ notesAdded: 1, booksAdded: 0 });
    expect(await prisma.note.count({ where: { userId: testUser.userId } })).toBe(1);

    const again = (await (await authedRequest.post('/api/v1/imports/kindle', { data: { clippings: CLIPPINGS, commit: true, addMissingBooks: true } })).json()).data;
    expect(again).toMatchObject({ notesAdded: 1, booksAdded: 1, skippedDuplicates: 1 });
    expect(await prisma.note.count({ where: { userId: testUser.userId } })).toBe(2);
  });

  test('a file with no highlights is refused', async ({ authedRequest }) => {
    const r = await authedRequest.post('/api/v1/imports/kindle', { data: { clippings: 'hello' } });
    expect(r.status()).toBe(400);
  });
});

test.describe('Get a copy links', () => {
  const book = { title: 'The Hobbit', authors: ['J.R.R. Tolkien'] };
  test('carry the affiliate tags only when set', () => {
    const plain = buildBuyLinks(book, { amazonDomain: 'www.amazon.com' });
    expect(plain.map((l) => l.store)).toEqual(['bookshop', 'amazon']);
    expect(plain.every((l) => !l.url.includes('tag=') && !l.url.includes('affiliate='))).toBe(true);
    const tagged = buildBuyLinks(book, { amazonDomain: 'www.amazon.co.uk', amazonTag: 'bunko-21', bookshopId: '1234' });
    expect(tagged.find((l) => l.store === 'amazon')!.url).toBe('https://www.amazon.co.uk/s?k=The%20Hobbit%20J.R.R.%20Tolkien&i=stripbooks&tag=bunko-21');
    expect(tagged.find((l) => l.store === 'bookshop')!.url).toContain('affiliate=1234');
  });

  test('an ISBN is searched instead of the title', () => {
    expect(buildBuyLinks({ ...book, isbn: '978-0-261-10221-7' }, { amazonDomain: 'www.amazon.com' })[1]!.url).toContain('k=9780261102217');
  });

  test('the book page endpoint answers for an own book only', async ({ authedRequest }) => {
    const made = await (await authedRequest.post('/api/v1/works', { data: book })).json();
    const r = await authedRequest.get(`/api/v1/works/${made.data.id}/buy-links`);
    expect(r.status()).toBe(200);
    expect((await r.json()).data.links).toHaveLength(2);
    expect((await authedRequest.get('/api/v1/works/00000000-0000-4000-8000-000000000000/buy-links')).status()).toBe(404);
  });
});
