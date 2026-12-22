import { test, expect } from '@playwright/test';
import { authorsOwnBooksFirst, googleBooksResting, isNotTheBook, queryCoverage, searchGoogleBooks, tidyResults, type MetadataCandidate } from '../src/modules/metadata/metadata.service';

// Black-box rounds 15-16: catalogue results full of other editions, box sets, study guides and books
// that have nothing to do with what was typed.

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
