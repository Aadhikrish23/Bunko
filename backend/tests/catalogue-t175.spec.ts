import { test, expect } from './fixtures/auth.fixture';
import { prisma } from '../src/config/prisma';
import { authorSoundKey, cleanAuthor, cleanTitle, qualityScore, saneYear } from '../src/modules/metadata/catalogue-clean';
import { catalogueKey, isConfirmed, learnBook, saveToCatalogue, searchLocalCatalogue, tidyCandidates } from '../src/modules/metadata/local-catalogue';
import type { MetadataCandidate } from '../src/modules/metadata/metadata.service';

// Unique per run so parallel workers and old rows never collide.
const run = Math.random().toString(36).slice(2, 8);
const title = `நிழல்முற்றம் ${run}`;
const author = `Test Author ${run}`;

function candidate(over: Partial<MetadataCandidate> = {}): MetadataCandidate {
  return {
    externalSource: 'web',
    externalId: `web:${run}`,
    title,
    authors: [author],
    coverImageUrl: null,
    firstPublishYear: 2019,
    language: 'Tamil',
    ...over,
  };
}

test.describe('Cleaning rules (T-177)', () => {
  test('keys ignore case, spacing, punctuation and accents, and keep Tamil letters', () => {
    expect(catalogueKey(' The  Stand! ')).toBe('thestand');
    expect(catalogueKey('Kan̲avu mayakkam')).toBe('kanavumayakkam');
    expect(catalogueKey('குமரி')).not.toBe('');
  });

  test('titles are tidied and junk titles are refused', () => {
    expect(cleanTitle('  "Dune" /  ')).toBe('Dune');
    expect(cleanTitle('Tamil̲ mutar̲pustakam =: Tamil first book')).toBe('Tamil̲ mutar̲pustakam / Tamil first book');
    expect(cleanTitle('THE GREAT GATSBY')).toBe('The Great Gatsby');
    expect(cleanTitle('Smell of December / மார்கழியின் சுகந்தம்')).toBe('Smell of December / மார்கழியின் சுகந்தம்');
    expect(cleanTitle('Call us Ph: 7397497273 Guide')).toBe('Call us Guide');
    for (const bad of ['', 'x', '1234', '...', 'untitled', 'unknown']) expect(cleanTitle(bad)).toBeNull();
    expect(cleanTitle('Chivaraku Migiledi (novel)')).toBe('Chivaraku Migiledi');
    expect(cleanTitle('Dune (Tamil novel)')).toBe('Dune');
    expect(cleanTitle('Dune (Part One)')).toBe('Dune (Part One)');
  });

  test('authors are tidied; placeholders, phone numbers and links are refused', () => {
    expect(cleanAuthor('Tolstoy, Leo')).toBe('Leo Tolstoy');
    expect(cleanAuthor('Centur̲aimuttu.')).toBe('Centur̲aimuttu');
    expect(cleanAuthor('Dr. A. P. J. Abdul Kalam')).toBe('A. P. J. Abdul Kalam');
    expect(cleanAuthor('Pr. SAM D JEBARAJ Ph: 7397497273')).toBe('Sam D Jebaraj');
    expect(cleanAuthor('Ursula K. Le Guin (1929-2018)')).toBe('Ursula K. Le Guin');
    expect(cleanAuthor('Sādhū.· Singha')).toBe('Sādhū Singha');
    expect(cleanAuthor('Mādhuri.* Bhide')).toBe('Mādhuri Bhide');
    expect(cleanAuthor('B. G. · Kāneṭakara')).toBe('B. G. Kāneṭakara');
    expect(cleanAuthor('Bhart?rhari')).toBe('Bhartrhari');
    expect(cleanAuthor('Kazuo Ishiguro Ishiguro (author)')).toBe('Kazuo Ishiguro');
    expect(cleanAuthor('KAZUO. ISHIGURO')).toBe('Kazuo Ishiguro');
    for (const bad of ['Unknown', 'Anonymous', '[name missing]', 'Various', 'n/a', '9876543210', 'a@b.com']) expect(cleanAuthor(bad)).toBeNull();
  });

  test('spellings of one name share a sound key; different people do not', () => {
    expect(authorSoundKey('Cujātā')).toBe(authorSoundKey('Sujatha'));
    expect(authorSoundKey('Kalki')).not.toBe(authorSoundKey('Sujatha'));
    expect(authorSoundKey('Mulk-Raj Anand')).toBe(authorSoundKey('Mulkraj Anand'));
    expect(authorSoundKey('A. Mani')).not.toBe(authorSoundKey('Ammani'));
    expect(authorSoundKey('A. Mani')).toBe(authorSoundKey('Ā Maṇi'));
    // Different initials are different people, however alike they sound.
    expect(authorSoundKey('C. Radhakrishnan')).not.toBe(authorSoundKey('S. Radhakrishnan'));
    expect(authorSoundKey('R. S. Aggarwal')).toBe(authorSoundKey('R.S. Agarwal'));
  });

  test('a year before printing or in the future is dropped; a fuller record scores higher', () => {
    expect(saneYear(1200)).toBeNull();
    expect(saneYear(2999)).toBeNull();
    expect(saneYear(1950)).toBe(1950);
    expect(qualityScore({ authors: ['A'], firstPublishYear: 1990, isbn: '9788119541195', pageCount: 100 })).toBeGreaterThan(qualityScore({ authors: ['A'] }));
  });
});

test.describe('Local catalogue (T-175, T-177)', () => {
  test.describe.configure({ mode: 'serial' });
  test.afterAll(async () => {
    await prisma.catalogueBook.deleteMany({ where: { OR: [{ authorKey: catalogueKey(author) }, { titleKey: { contains: run } }] } });
  });

  test('a web book is confirmed only when an ISBN resolved to it', () => {
    expect(isConfirmed(candidate())).toBe(false);
    expect(isConfirmed(candidate({ externalId: '9788119541195' }))).toBe(true);
    expect(isConfirmed(candidate({ externalSource: 'open-library', externalId: 'OL1W' }))).toBe(true);
  });

  test('a saved book is found again by title and by author, marked unconfirmed', async () => {
    expect(await saveToCatalogue([candidate()])).toBe(1);
    const byTitle = await searchLocalCatalogue(title);
    const hit = byTitle.books.find((c) => c.title === title);
    expect(hit?.unconfirmed).toBe(true);
    expect(hit?.externalSource).toBe('web');
    expect((await searchLocalCatalogue(author)).books.map((c) => c.title)).toContain(title);
  });

  test('saving the same book again adds nothing', async () => {
    expect(await saveToCatalogue([candidate()])).toBe(0);
  });

  test('a confirmed web book answers a search by itself; an unconfirmed one or an open-catalogue English one does not', async () => {
    expect((await searchLocalCatalogue(title)).enough).toBe(false);
    const confirmedTitle = `Kadal Nilavu ${run}`;
    await saveToCatalogue([candidate({ title: confirmedTitle, externalId: '9788119541201' })]);
    expect((await searchLocalCatalogue(confirmedTitle)).enough).toBe(true);
    const english = `Quiet Garden ${run}`;
    await saveToCatalogue([candidate({ externalSource: 'open-library', externalId: `OL${Date.now()}W`, title: english, language: null })]);
    expect((await searchLocalCatalogue(english)).enough).toBe(false);
  });

  test('Google Books and Hardcover results are never stored', async () => {
    const t = `Never Stored ${run}`;
    await saveToCatalogue([
      candidate({ externalSource: 'google-books', externalId: 'g1', title: t }),
      candidate({ externalSource: 'hardcover', externalId: 'h1', title: `${t} 2` }),
    ]);
    expect(await prisma.catalogueBook.count({ where: { title: { startsWith: 'Never Stored' }, authorKey: catalogueKey(author) } })).toBe(0);
  });

  test('a confirmed result upgrades the saved book; an unconfirmed one never downgrades it', async () => {
    await saveToCatalogue([candidate({ externalId: '9788119541195', pageCount: 320 })]);
    await saveToCatalogue([candidate({ pageCount: 999 })]);
    const row = await prisma.catalogueBook.findFirstOrThrow({ where: { titleKey: catalogueKey(title), authorKey: catalogueKey(author) } });
    expect(row.confirmed).toBe(true);
    expect(row.sourceId).toBe('9788119541195');
    expect(row.pageCount).toBe(320);
    expect(row.quality).toBeGreaterThan(40);
    expect((await searchLocalCatalogue(title)).books.find((c) => c.title === title)?.unconfirmed).toBeUndefined();
  });

  test('half-baked records are not stored: no author, junk title, placeholder author', async () => {
    const before = await prisma.catalogueBook.count();
    await saveToCatalogue([
      candidate({ authors: [], title: `No Author ${run}` }),
      candidate({ title: '1234' }),
      candidate({ authors: ['Anonymous'], title: `Anon ${run}` }),
    ]);
    expect(await prisma.catalogueBook.count()).toBe(before);
  });

  test('a book a reader adds that we do not hold joins the catalogue, once', async () => {
    const t = `Reader Book ${run}`;
    expect(await learnBook({ title: t, authors: [author], firstPublishYear: 2020 })).toBe(true);
    expect(await learnBook({ title: t, authors: [author] })).toBe(false);
    const row = await prisma.catalogueBook.findFirstOrThrow({ where: { titleKey: catalogueKey(t) } });
    expect(row.source).toBe('reader');
    expect(row.confirmed).toBe(false);
  });

  test('adding a new book through the API says the catalogue grew; adding a held one does not', async ({ authedRequest }) => {
    const t = `API Added ${run}`;
    const first = await authedRequest.post('/api/v1/works', { data: { title: t, authors: [author] } });
    expect(first.status()).toBe(201);
    expect((await first.json()).data.catalogueAdded).toBe(true);
    await prisma.catalogueBook.findFirstOrThrow({ where: { titleKey: catalogueKey(t) } });
    const again = await authedRequest.post('/api/v1/works', { data: { title: t, authors: [author] } });
    expect((await again.json()).data.catalogueAdded).toBeUndefined();
  });

  test('an entry not checked for 180 days is not trusted', async () => {
    await prisma.catalogueBook.updateMany({
      where: { authorKey: catalogueKey(author) },
      data: { lastCheckedAt: new Date(Date.now() - 200 * 24 * 3600 * 1000) },
    });
    expect((await searchLocalCatalogue(title)).books).toEqual([]);
  });

  test('a typed book is found by author and title together, and a name is found as it sounds', async () => {
    const lantern = `Lanternfish Almanac ${run}`;
    await learnBook({ title: lantern, authors: ['Orsolya Pembrook-Vance'], language: 'English' });
    expect((await searchLocalCatalogue(`Pembrook-Vance lanternfish ${run}`)).books.map((c) => c.title)).toContain(lantern);
    const romanized = `Viṣṇupuram ${run}`;
    await saveToCatalogue([candidate({ externalSource: 'open-library', externalId: `OL${Date.now()}W`, title: romanized, authors: [`Cujātā Rangan ${run}`] })]);
    expect((await searchLocalCatalogue(`Sujatha vishnupuram ${run}`)).books.map((c) => c.title)).toContain(romanized);
  });

  test('results are tidied: one entry per book, labels and repeated words out of names, a held book fills gaps', () => {
    const klara = (over: Partial<MetadataCandidate>): MetadataCandidate => ({ externalSource: 'open-library', externalId: 'OL1W', title: 'Klara and the Sun', authors: ['Kazuo Ishiguro'], coverImageUrl: null, firstPublishYear: 2021, ...over });
    const shown = tidyCandidates(
      [
        klara({}),
        klara({ externalId: 'OL2W', authors: ['Kazuo Ishiguro Ishiguro (author)'], firstPublishYear: 1901, coverImageUrl: 'https://x/c.jpg' }),
        klara({ externalId: 'OL3W', title: 'KLARA AND THE SUN', authors: ['KAZUO. ISHIGURO'] }),
        klara({ externalId: 'OL4W', title: 'Chivaraku Migiledi (novel)', authors: [] }),
      ],
    );
    expect(shown.map((c) => c.title)).toEqual(['Klara and the Sun', 'Chivaraku Migiledi']);
    expect(shown[0]!.firstPublishYear).toBe(2021);
    expect(shown[0]!.coverImageUrl).toBe('https://x/c.jpg');
    expect(shown[0]!.authors).toEqual(['Kazuo Ishiguro']);
  });

  test('a one-letter search finds nothing', async () => {
    expect((await searchLocalCatalogue('a')).books).toEqual([]);
  });
});
