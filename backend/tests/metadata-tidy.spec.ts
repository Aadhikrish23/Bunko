import { test, expect } from '@playwright/test';
import { isNotTheBook, queryCoverage, tidyResults, type MetadataCandidate } from '../src/modules/metadata/metadata.service';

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
