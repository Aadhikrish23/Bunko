import { test, expect } from '@playwright/test';
import { authorsOwnBooksFirst, hardcoverHitsToCandidates, googleBooksResting, isNotTheBook, queryCoverage, searchGoogleBooks, searchBookMetadata, searchForReader, tidyResults, type MetadataCandidate } from '../src/modules/metadata/metadata.service';
import { redisConnection } from '../src/lib/queue';
import { env } from '../src/config/env';

// Black-box rounds 15-16: catalogue results full of other editions, box sets, study guides and books
// that have nothing to do with what was typed.

// The Hardcover tests stub fetch, so any key will do; CI has none and the code skips Hardcover without one.
const realKey = env.HARDCOVER_API_KEY;
test.beforeAll(() => {
  env.HARDCOVER_API_KEY ||= 'test-key';
});
test.afterAll(() => {
  env.HARDCOVER_API_KEY = realKey;
});

const c = (over: Partial<MetadataCandidate>): MetadataCandidate => ({
  externalSource: 'google-books',
  externalId: Math.random().toString(36),
  title: 'The Hobbit',
  authors: ['J.R.R. Tolkien'],
  coverImageUrl: null,
  firstPublishYear: null,
  ...over,
});

test.describe('tidyResults', () => {
  test('books of a series that share the name before a colon stay apart', () => {
    const results = tidyResults('mistborn', [
      c({ title: 'Mistborn: The Final Empire', authors: ['Brandon Sanderson'] }),
      c({ title: 'Mistborn: The Well of Ascension', authors: ['Brandon Sanderson'] }),
      c({ title: 'Mistborn: The Well of Ascension', authors: ['Brandon Sanderson'] }),
    ]);
    expect(results.map((r) => r.title)).toEqual(['Mistborn: The Final Empire', 'Mistborn: The Well of Ascension']);
  });

  test('a series name finds its books, whose titles do not contain it', () => {
    const results = tidyResults('mistborn', [
      c({ title: 'The Final Empire', authors: ['Brandon Sanderson'], seriesName: 'Mistborn' }),
      c({ title: 'The Well of Ascension', authors: ['Brandon Sanderson'], seriesName: 'Mistborn' }),
    ]);
    expect(results).toHaveLength(2);
  });

  test('a subtitle that only says what kind of book it is does not split it', () => {
    const results = tidyResults('circe', [c({ title: 'Circe', authors: ['Madeline Miller'] }), c({ title: 'Circe: A Novel', authors: ['Madeline Miller'] })]);
    expect(results).toHaveLength(1);
  });

  test('one entry per book: the edition credited to fewest people, then the richest', () => {
    const results = tidyResults('the hobbit', [
      c({ title: 'The Hobbit', authors: ['Charles Dixon', 'Sean Deming', 'J.R.R. Tolkien'], coverImageUrl: 'x' }),
      c({ title: 'The Hobbit', authors: ['J.R.R. Tolkien'] }),
      c({ title: 'The Hobbit', authors: ['J.R.R. Tolkien'], coverImageUrl: 'y', pageCount: 310 }),
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]!.authors).toEqual(['J.R.R. Tolkien']);
    expect(results[0]!.pageCount).toBe(310);
  });

  test('"Dune. Frank Herbert" and "Dune" are the same book', () => {
    const results = tidyResults('dune', [c({ title: 'Dune', authors: ['Frank Herbert'] }), c({ title: 'Dune. Frank Herbert', authors: ['Frank Herbert'] })]);
    expect(results).toHaveLength(1);
  });

  test('two different books that share a title stay two', () => {
    const results = tidyResults('circe', [c({ title: 'Circe', authors: ['Madeline Miller'] }), c({ title: 'Circe', authors: ['Someone Else'] })]);
    expect(results).toHaveLength(2);
  });

  test('summaries, study guides and box sets are dropped unless asked for', () => {
    const results = tidyResults('hail mary andy weir', [
      c({ title: "Andy Weir's 3-Book Collection Set (Project Hail Mary, Artemis, the Martian)", authors: ['Andy Weir'] }),
      c({ title: 'SUMMARY of Project Hail Mary by Andy Weir', authors: ['Eric Chapman'] }),
      c({ title: 'Project Hail Mary', authors: ['Andy Weir'] }),
    ]);
    expect(results.map((r) => r.title)).toEqual(['Project Hail Mary']);
    expect(isNotTheBook('Dune Summary', 'dune summary')).toBe(false);
    expect(isNotTheBook('Dune Summary: a study guide', 'dune')).toBe(true);
  });

  test('results that hold little of what was typed are dropped; a typo does not drop the right one', () => {
    expect(queryCoverage('the left hand of darknes', 'The Left Hand of Darkness', ['Ursula K. Le Guin'])).toBe(1);
    expect(queryCoverage('the left hand of darknes', 'The Book of Mormon', [])).toBeLessThan(0.6);
    const results = tidyResults('the left hand of darknes', [c({ title: 'The Book of Mormon', authors: [] }), c({ title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] })]);
    expect(results.map((r) => r.title)).toEqual(['The Left Hand of Darkness']);
  });
});

test.describe('tidyResults, round 18', () => {
  test('an essay about a book is not another copy of it', () => {
    const results = tidyResults('kindred octavia', [
      c({ title: 'Kindred', authors: ['Octavia E. Butler'] }),
      c({ title: "Blood, Genes and Gender in Octavia Butler's Kindred and Dawn", authors: ['Nancy Jesser'], firstPublishYear: 1970 }),
    ]);
    expect(results.map((r) => r.title)).toEqual(['Kindred']);
  });

  test('a copy with no author never beats the same book with one, and the earliest year wins', () => {
    const results = tidyResults('dune', [
      c({ title: 'Dune', authors: [], firstPublishYear: 1965, coverImageUrl: 'x' }),
      c({ title: 'Dune', authors: ['Frank Herbert'], firstPublishYear: 2021 }),
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]!.authors).toEqual(['Frank Herbert']);
    expect(results[0]!.firstPublishYear).toBe(1965);
  });
});

test.describe('round 20', () => {
  test('two swapped letters in a short word still count as typed ("wnid" for "wind")', () => {
    expect(queryCoverage('the name of the wnid', 'The Name of the Wind', ['Patrick Rothfuss'])).toBe(1);
    expect(queryCoverage('the name of the wxyz', 'The Name of the Wind', [])).toBeLessThan(1);
  });

  test('"Unknown" as an author is a gap: the named copy of the book is the one kept', () => {
    const results = tidyResults('the name of the wind', [
      c({ title: 'The Name of the Wind', authors: ['Unknown'], coverImageUrl: 'x' }),
      c({ title: 'The Name of the Wind', authors: ['Patrick Rothfuss'] }),
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]!.authors).toEqual(['Patrick Rothfuss']);
  });

  test('a person\'s own books come before books that merely carry her name in the title', () => {
    const list = [
      c({ title: 'Ursula K. Le Guin', authors: ['Harold Bloom'] }),
      c({ title: 'A Wizard of Earthsea', authors: ['Ursula K. Le Guin'] }),
      c({ title: 'The Dispossessed', authors: ['Ursula K. Le Guin'] }),
      c({ title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'] }),
    ];
    expect(authorsOwnBooksFirst('ursula le guin', list).map((x) => x.title)).toEqual([
      'A Wizard of Earthsea',
      'The Dispossessed',
      'The Left Hand of Darkness',
      'Ursula K. Le Guin',
    ]);
    expect(authorsOwnBooksFirst('dune', list)).toEqual(list);
  });
});

test.describe('round 22: synopsis and subjects fit for an English listing', () => {
  test('a short or foreign description is not a synopsis; a real English blurb is', async () => {
    const { usableSynopsis, cleanSubjects } = await import('../src/modules/metadata/metadata.service');
    expect(usableSynopsis('Da war eine Mauer.', 'English')).toBeNull();
    expect(usableSynopsis('Es war einmal ein Mann, der in einer kleinen Stadt am Rande der Wüste lebte und nichts von der Welt wusste.', 'English')).toBeNull();
    expect(usableSynopsis('A young wizard is sent to a school on a distant island, where he learns the names of things and the cost of using them.', 'English')).not.toBeNull();
    expect(usableSynopsis('Es war einmal ein Mann, der in einer kleinen Stadt am Rande der Wüste lebte und nichts von der Welt wusste.', 'German')).not.toBeNull();
    expect(cleanSubjects(['Fiction', 'Ficción', 'Ciencia-ficción', 'Anarquismo', 'Magic', 'Magic in fiction', 'Fantasy'])).toEqual(['Fiction', 'Magic', 'Fantasy']);
  });
});

test.describe('round 23: the series the siblings agree on', () => {
  test('a label that shares a word with the title beats a stray spin-off', async () => {
    const { pickSeriesName } = await import('../src/modules/metadata/metadata.service');
    const votes = new Map([['Fantastic Beasts', 3], ['Harry Potter', 2]]);
    expect(pickSeriesName(votes, "Harry Potter and the Philosopher's Stone")).toBe('Harry Potter');
    expect(pickSeriesName(new Map([['The Stormlight Archive', 4], ['Cosmere', 1]]), 'The Way of Kings')).toBe('The Stormlight Archive');
    expect(pickSeriesName(new Map(), 'Dune')).toBeNull();
  });
});

test.describe('round 24: edition labels do not make another book', () => {
  test('"Annotated", "Illustrated", "Pride & Prejudice" and a botched "Jane Jane" credit are one book', () => {
    const results = tidyResults('pride and prejudice', [
      c({ title: 'Pride and Prejudice', authors: ['Jane Austen'] }),
      c({ title: 'Pride and Prejudice Annotated', authors: ['Jane Austen'] }),
      c({ title: 'Pride and Prejudice Illustrated', authors: ['Jane Austen'] }),
      c({ title: 'Pride & Prejudice', authors: ['Jane Austen'] }),
      c({ title: 'PRIDE and PREJUDICE by Jane Austen', authors: ['Jane Jane'] }),
    ]);
    expect(results).toHaveLength(1);
  });
});

// Owner report, 2026-12-22: one book listed several times, and searches taking seconds.
test.describe('the same book under different credits', () => {
  test('spellings of a name, and translators or narrators joined to it, are one book', () => {
    const results = tidyResults('crime and punishment', [
      c({ title: 'Crime and Punishment', authors: ['Dostoyevsky'] }),
      c({ title: 'Crime and Punishment', authors: ['Fyodor Dostoevsky & Priscilla Meyer'] }),
      c({ title: 'Crime And Punishment', authors: ['Fyodor Dostoevsky'], coverImageUrl: 'x', firstPublishYear: 1866 }),
      c({ title: 'Crime and Punishment', authors: ['Constance Garnett & Fyodor Dostoevsky & George Guidall'] }),
    ]);
    expect(results.map((r) => r.authors)).toEqual([['Fyodor Dostoevsky']]);
  });

  test('an author spelled two ways with the same given name is one book', () => {
    const results = tidyResults('ponniyin selvan', [
      c({ title: 'Ponniyin Selvan', authors: ['Kalki R. Krishnamurthy'], coverImageUrl: 'x' }),
      c({ title: 'Ponniyin Selvan', authors: ['Kalki Kirushnamoorthy'], coverImageUrl: 'y' }),
    ]);
    expect(results).toHaveLength(1);
  });

  test('a one-word pen name is the same person as the fuller credit', () => {
    const results = tidyResults('ponniyin selvan', [
      c({ title: 'Ponniyin Selvan', authors: ['Kalki R. Krishnamurthy'], coverImageUrl: 'x' }),
      c({ title: 'Ponniyin selvan', authors: ['Kalki'], coverImageUrl: 'y' }),
    ]);
    expect(results).toHaveLength(1);
  });

  test('round 34: the author most entries credit leads; an unread namesake goes last', () => {
    const c = (title: string, authors: string[], readers?: number, year = 2000): MetadataCandidate =>
      ({ title, authors, readers, firstPublishYear: year, coverImageUrl: 'x', language: 'English', source: 'open-library', externalId: title + authors.join() } as unknown as MetadataCandidate);
    const principito = tidyResults('el principito', [
      c('EL PRINCIPITO', ['Joann Sfar'], 8, 2010),
      c('El Principito', ['Antoine de Saint Exupery'], 7, 1943),
      c('El Principito', ['de Saint-Exupery, Antoine'], undefined, 2024),
    ]);
    expect(principito[0]!.authors[0]).toMatch(/Saint/);
    const orwell = tidyResults('1984', [
      c('1984', ['George Orwell'], 22602, 1948),
      c('1984', ['Mary Shelley'], 1, 1818),
      c('1984 / Animal Farm', ['George Orwell'], 1100, 1945),
    ]);
    expect(orwell.map((r) => r.authors[0])).toEqual(['George Orwell', 'George Orwell', 'Mary Shelley']);
  });

  test('study guides in other languages are not the book', () => {
    expect(isNotTheBook('Cien años de soledad: resumen y análisis', 'cien años de soledad')).toBe(true);
    expect(isNotTheBook('Guía de estudio: Cien años de soledad', 'cien años de soledad')).toBe(true);
    expect(isNotTheBook('Résumé de L\'Étranger', 'l\'etranger')).toBe(true);
    expect(isNotTheBook('Cien años de soledad', 'cien años de soledad')).toBe(false);
    expect(isNotTheBook('Resumen de Dune', 'dune resumen')).toBe(false);
  });

  test('summary and discussion booklets are not the book', () => {
    expect(isNotTheBook('Summary - a Man Called Ove', 'a man called ove')).toBe(true);
    expect(isNotTheBook('Conversations on a Man Called Ove', 'a man called ove')).toBe(true);
    expect(isNotTheBook('Conversations with Friends', 'conversations with friends')).toBe(false);
  });

  test('a bare entry with no cover or year goes when a real one has the same title', () => {
    const results = tidyResults('crime and punishment', [
      c({ title: 'Crime and Punishment', authors: ['Leo Tolstoy'] }),
      c({ title: 'Crime and Punishment', authors: ['Fyodor Dostoevsky'], coverImageUrl: 'x' }),
    ]);
    expect(results.map((r) => r.authors[0])).toEqual(['Fyodor Dostoevsky']);
  });

  test('different books that share a title all stay', () => {
    const results = tidyResults('white nights', [
      c({ title: 'White Nights', authors: ['Ann Cleeves'], coverImageUrl: 'a' }),
      c({ title: 'White Nights', authors: ['Fyodor Dostoevsky'], coverImageUrl: 'b' }),
      c({ title: 'White Nights', authors: ['Menachem Begin'], coverImageUrl: 'c' }),
    ]);
    expect(results).toHaveLength(3);
  });
});

test('Google Books is left alone for a while once it says the quota is gone', async () => {
  const real = global.fetch;
  let asked = 0;
  global.fetch = (async () => {
    asked += 1;
    return new Response('{}', { status: 429 });
  }) as typeof fetch;
  try {
    expect(await searchGoogleBooks('dune', 'key')).toEqual([]);
    expect(googleBooksResting()).toBe(true);
    expect(await searchGoogleBooks('emma', 'key')).toEqual([]);
    expect(asked).toBe(1);
  } finally {
    global.fetch = real;
  }
});

test('how widely a book is read decides which of one title comes first', async () => {
  const real = global.fetch;
  const author = (n: string) => [{ author: { name: n } }];
  global.fetch = (async (input: unknown) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.hardcover.app') {
      const books = ['Ann Cleeves', 'Menachem Begin', 'Fyodor Dostoevsky'].map((n, i) => ({ id: i + 1, title: 'Zzq Nights', contributions: author(n), users_count: i === 2 ? 126 : 1 }));
      return Response.json({ data: { books } });
    }
    if (url.hostname === 'openlibrary.org' && url.pathname === '/search.json') {
      return Response.json({ docs: [] });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  try {
    const results = await searchBookMetadata(`Zzq Nights`, undefined);
    expect(results[0]?.authors).toEqual(['Fyodor Dostoevsky']);
    expect(results[0]?.readers).toBe(126);
  } finally {
    global.fetch = real;
    await redisConnection.del('metadata:search:v10:any:zzq nights');
  }
});

test('several copies of one book are not enough of an answer: the main catalogue is joined in', async () => {
  const real = global.fetch;
  const asked: string[] = [];
  global.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.hardcover.app') {
      asked.push(String(init?.body));
      const books = [1, 2, 3].map((id) => ({ id, title: 'Zzq Selvan', contributions: [{ author: { name: 'Kalki' } }] }));
      return Response.json({ data: { books } });
    }
    if (url.hostname === 'openlibrary.org' && url.pathname === '/search.json') {
      return Response.json({ docs: [{ key: '/works/OL2W', title: 'Zzq Selvan - Part 1', author_name: ['Kalki'], cover_i: 1 }] });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  try {
    const results = await searchBookMetadata('Zzq Selvan');
    expect(results.map((r) => r.title)).toEqual(['Zzq Selvan', 'Zzq Selvan - Part 1']);
    // Without a key (CI) Hardcover is not asked at all.
    if (asked.length > 0) expect(asked[0]).toContain('order_by: {users_count: desc}');
  } finally {
    global.fetch = real;
    await redisConnection.del('metadata:search:v10:any:zzq selvan');
  }
});

test.describe('order and leftovers', () => {
  test('books that share a title are listed by how widely they are held', () => {
    const results = tidyResults('white nights', [
      c({ title: 'White Nights', authors: ['Melissa De La Cruz'], coverImageUrl: 'a', readers: 3 }),
      c({ title: 'White Nights', authors: ['Ann Cleeves'], coverImageUrl: 'b' }),
      c({ title: 'White Nights', authors: ['Fyodor Dostoevsky'], coverImageUrl: 'c', readers: 126 }),
    ]);
    expect(results.map((r) => r.authors[0])).toEqual(['Fyodor Dostoevsky', 'Melissa De La Cruz', 'Ann Cleeves']);
  });

  test("the author's name in front of a title or a language after it is the same book", () => {
    const results = tidyResults('ponniyin selvan', [
      c({ title: 'Ponniyin Selvan', authors: ['Kalki'], coverImageUrl: 'a' }),
      c({ title: "Kalki R. Krishnamurthy's Ponniyin selvan", authors: ['Kalki'], coverImageUrl: 'b' }),
      c({ title: 'Ponniyin Selvan - Tamil', authors: ['Kalki', 'GIRI'], coverImageUrl: 'c' }),
    ]);
    expect(results.map((r) => r.title)).toEqual(['Ponniyin Selvan']);
  });

  test('volumes stay, in order, after the whole work; a set of volumes is dropped', () => {
    const results = tidyResults('ponniyin selvan', [
      c({ title: 'Ponniyin Selvan - Part IV', authors: ['Kalki'], coverImageUrl: 'a' }),
      c({ title: 'Ponniyin Selvan - Part 1', authors: ['Kalki'], coverImageUrl: 'b' }),
      c({ title: 'Ponniyin Selvan', authors: ['Kalki'], coverImageUrl: 'c' }),
      c({ title: 'Ponniyin Selvan (Vol 1-3)', authors: ['Kalki'], coverImageUrl: 'd' }),
      c({ title: 'KALKIYIN PONNIYIN SELVAN / பொன்னியின் செல்வன் (பாகம் 1-3)', authors: ['Kalki'], coverImageUrl: 'e' }),
    ]);
    expect(results.map((r) => r.title)).toEqual(['Ponniyin Selvan', 'Ponniyin Selvan - Part 1', 'Ponniyin Selvan - Part IV']);
  });

  test('an entry naming nobody goes when there are enough with an author', () => {
    const results = tidyResults('harry potter', [
      c({ title: 'Harry Potter and the Goblet of Fire', authors: ['J. K. Rowling'] }),
      c({ title: 'Harry Potter in Calcutta', authors: [], coverImageUrl: 'x' }),
      c({ title: 'Harry Potter and the Deathly Hallows', authors: ['J. K. Rowling'] }),
    ]);
    expect(results.map((r) => r.title)).not.toContain('Harry Potter in Calcutta');
  });
});

test('Hardcover search hits keep the volumes and their numbers, and drop fuzzy noise', () => {
  const series = { position: 2, series: { name: 'Veerayuga Nayagan Velpaari' } };
  const found = hardcoverHitsToCandidates('velpari', [
    { document: { id: '3054289', title: 'Veerayuga Nayagan Velpaari, Volume 2', author_names: ['Su. Venkatesan'], release_year: 2016, pages: 800, users_count: 2, featured_series: series } },
    { document: { id: '569089', title: 'The Roll-Away Pumpkin', author_names: ['Daniela Volpari'], pages: 38 } },
  ]);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ externalSource: 'hardcover', externalId: '3054289', pageCount: 800, seriesName: 'Veerayuga Nayagan Velpaari', seriesPosition: 2 });
});

test('a bare series entry does not swallow the books of the series', () => {
  const by = ['Brandon Sanderson'];
  const results = tidyResults('mistborn', [
    c({ title: 'Mistborn', authors: by, readers: 3 }),
    c({ title: 'Mistborn: The Final Empire', authors: by, readers: 14020 }),
    c({ title: 'Mistborn: Secret History', authors: by, readers: 2868 }),
  ]);
  expect(results.map((r) => r.title)).toEqual(expect.arrayContaining(['Mistborn: The Final Empire', 'Mistborn: Secret History']));
});

test('a catalogue that cannot be reached is not reported as "no such book"', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  try {
    await expect(searchForReader(`unreachable ${Date.now()}`)).rejects.toMatchObject({ statusCode: 503 });
  } finally {
    globalThis.fetch = real;
  }
});

test('copies of one entry do not stop the wider Hardcover search', async () => {
  const real = globalThis.fetch;
  const books4 = (title: string) => [1, 2, 3, 4].map((id) => ({ id, title, users_count: 3, contributions: [] }));
  globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
    const hardcover = String(input).includes('hardcover');
    const loose = hardcover && String(init?.body).includes('search(');
    const word = /wardstone\d+/i.exec(String(init?.body) + decodeURIComponent(String(input)))?.[0] ?? '';
    const books = books4(word);
    const hits = ['The Spark', 'The Flame'].map((sub, i) => ({ document: { id: 9 + i, title: `${word}: ${sub}`, author_names: ['A. Writer'], users_count: 900 } }));
    const body = loose ? { data: { search: { results: { hits } } } } : hardcover ? { data: { books } } : { docs: [], items: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  try {
    // A new word each run, so a cached answer can't stand in for the search.
    const name = `wardstone${Date.now() % 100_000_000}`;
    const found = await searchBookMetadata(name);
    expect(found.map((r) => r.title)).toContain(`${name}: The Spark`);
  } finally {
    globalThis.fetch = real;
  }
});

test.describe('round 29: the book most people mean', () => {
  test('a catalogue that dropped the leading article does not rename the book', () => {
    const results = tidyResults('the stand', [
      c({ title: 'The Stand', authors: ['Stephen King'], readers: 5658, externalSource: 'hardcover', firstPublishYear: 1978 }),
      c({ title: 'Stand', authors: ['Stephen King'], firstPublishYear: 1978, coverImageUrl: 'x' }),
      c({ title: 'The Stand: Hardcases', authors: ['Roberto Aguirre-Sacasa'], readers: 15, firstPublishYear: 2012 }),
    ]);
    expect(results[0]?.title).toBe('The Stand');
    expect(results[0]?.readers).toBe(5658);
  });

  test('of two books that share a title, the widely read one is listed first', () => {
    const results = tidyResults('it', [
      c({ title: 'IT', authors: ['Ayers Brooks'], firstPublishYear: 2010 }),
      c({ title: 'It', authors: ['Stephen King'], readers: 5092, externalSource: 'hardcover', firstPublishYear: 1986 }),
    ]);
    expect(results[0]?.authors[0]).toBe('Stephen King');
  });
});

test.describe('round 30: author searches and themed editions', () => {
  test('her novels come before books that carry her name in the title', () => {
    const by = (title: string) => c({ title, authors: ['Ursula K. Le Guin'] });
    const ranked = authorsOwnBooksFirst('ursula k le guin', [by('Ursula K. Le Guin: The Last Interview'), by("Ursula K. Le Guin's Book of Cats"), by('The Left Hand of Darkness'), by('A Wizard of Earthsea')]);
    expect(ranked.slice(0, 2).map((r) => r.title).sort()).toEqual(['A Wizard of Earthsea', 'The Left Hand of Darkness']);
  });

  test('a house edition stands after the plain book', () => {
    const results = tidyResults('harry potter', [
      c({ title: 'Harry Potter and the Chamber of Secrets - Slytherin Edition', authors: ['J. K. Rowling'], firstPublishYear: 1998, coverImageUrl: 'x' }),
      c({ title: "Harry Potter and the Sorcerer's Stone", authors: ['J. K. Rowling'], firstPublishYear: 1997, coverImageUrl: 'x' }),
    ]);
    expect(results[0]?.title).toBe("Harry Potter and the Sorcerer's Stone");
  });
});

test.describe('words run together', () => {
  test('"lefthand of darknes" still finds The Left Hand of Darkness', () => {
    expect(queryCoverage('the lefthand of darknes', 'The Left Hand of Darkness', ['Ursula K. Le Guin'])).toBe(1);
    expect(queryCoverage('the lefthand of darknes', 'Piranesi', ['Susanna Clarke'])).toBe(0);
  });
});
