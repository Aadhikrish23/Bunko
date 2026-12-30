import { expect, test } from '@playwright/test';
import { cleanIsbn, isbnForms, tamilSpellings, toOpenLibraryLanguage } from '../src/modules/metadata/search-helpers';
import { parseGoogleBooksFeed, searchAuthorWorks } from '../src/modules/metadata/metadata.service';

test.describe('search helpers (round 35 audit)', () => {
  test('the language filter uses the codes Open Library knows', () => {
    expect(toOpenLibraryLanguage('ta')).toBe('tam');
    expect(toOpenLibraryLanguage('hi')).toBe('hin');
    expect(toOpenLibraryLanguage('ja')).toBe('jpn');
    expect(toOpenLibraryLanguage('es')).toBe('spa');
    expect(toOpenLibraryLanguage('fr')).toBe('fre');
    expect(toOpenLibraryLanguage('de')).toBe('ger');
  });

  test('an ISBN is asked for in both forms, and only real ISBNs are taken', () => {
    expect(isbnForms('978-0-441-17271-9')).toEqual(['9780441172719', '0441172717']);
    expect(isbnForms('0441172717')).toEqual(['9780441172719', '0441172717']);
    expect(isbnForms('9791032305690')).toEqual(['9791032305690']); // no 10-digit form outside 978
    expect(cleanIsbn('not an isbn')).toBeNull();
    expect(cleanIsbn('12345')).toBeNull();
  });

  test('a Tamil title typed the way it sounds gets Tamil-letter spellings', () => {
    expect(tamilSpellings('por thozhil pazhagu')[0]).toBe('போர் தொழில் பழகு');
    expect(tamilSpellings('meiyazhagan')).toContain('மெய்யழகன்');
    expect(tamilSpellings('meiyalagan')).toContain('மெய்யழகன்');
    expect(tamilSpellings('kumari keera')).toContain('குமரி கீரா');
    expect(tamilSpellings('பொன்னியின்')).toEqual([]);
  });
});

test.describe('author search', () => {
  const realFetch = globalThis.fetch;
  test.afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("an author's books come best-known first, without interviews or collections", async () => {
    const asked: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      asked.push(url);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (url.includes('/search/authors.json')) return json({ docs: [{ key: 'OL1A', name: 'Ursula K. Le Guin', work_count: 400 }, { key: 'OL2A', name: 'Ursula Someone', work_count: 5 }] });
      if (url.includes('author_key=OL1A')) {
        return json({
          docs: [
            { key: '/works/OL1W', title: 'The Left Hand of Darkness', author_name: ['Ursula K. Le Guin'], edition_count: 90 },
            { key: '/works/OL2W', title: 'The Dispossessed', author_name: ['Ursula K. Le Guin'], edition_count: 70 },
            { key: '/works/OL3W', title: 'The Last Interview', author_name: ['Ursula K. Le Guin'], edition_count: 2 },
            { key: '/works/OL4W', title: 'The Complete Orsinia (collected stories)', author_name: ['Ursula K. Le Guin'], edition_count: 3 },
          ],
        });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
    const found = await searchAuthorWorks('ursula k le guin');
    expect(found.map((c) => c.title)).toEqual(['The Left Hand of Darkness', 'The Dispossessed']);
    expect(asked.some((u) => u.includes('author_key=OL1A') && u.includes('sort=editions'))).toBe(true);
  });

  test('a name no author record matches fully lists nothing', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ docs: [{ key: 'OL9A', name: 'Giovanni Piranesi', work_count: 2 }] }), { status: 200 })) as typeof fetch;
    expect(await searchAuthorWorks('piranesi')).toEqual([]);
  });
});

test("Google Books' older feed gives a Tamil book's details (the ISBN fallback)", () => {
  const xml = "<feed><entry><id>http://www.google.com/books/feeds/volumes/LCL4zgEACAAJ</id><title type='text'>வெய்யோன்</title><link rel='http://schemas.google.com/books/2008/thumbnail' type='image/x-unknown' href='http://books.google.com/books/content?id=LCL4zgEACAAJ&amp;printsec=frontcover&amp;img=1&amp;zoom=5'/><dc:creator>ஜெயமோகன்</dc:creator><dc:date>2016-01-08</dc:date><dc:format>850 pages</dc:format><dc:format>book</dc:format><dc:identifier>LCL4zgEACAAJ</dc:identifier><dc:identifier>ISBN:9789384149970</dc:identifier><dc:language>ta</dc:language><dc:publisher>1000.0</dc:publisher><dc:subject>Fiction</dc:subject><dc:title>வெய்யோன்</dc:title></entry></feed>";
  const [book] = parseGoogleBooksFeed(xml);
  expect(book).toMatchObject({ externalSource: "google-books", externalId: "LCL4zgEACAAJ", title: "வெய்யோன்", authors: ["ஜெயமோகன்"], firstPublishYear: 2016, pageCount: 850, language: "Tamil" });
  expect(book!.coverImageUrl).toBe("https://books.google.com/books/content?id=LCL4zgEACAAJ&printsec=frontcover&img=1&zoom=1");
  expect(parseGoogleBooksFeed("<feed></feed>")).toEqual([]);
});
