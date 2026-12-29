import { test, expect } from '@playwright/test';
import { pickMatchingCover } from '../src/modules/library/library.service';
import { rankByTitleMatch } from '../src/modules/metadata/metadata.service';

// R1-02 / R1-10: covers only from the same book, and the closest titles first. Pure.

const candidate = (title: string, authors: string[], cover = `https://covers.example/${encodeURIComponent(title)}.jpg`) => ({
  title,
  authors,
  coverImageUrl: cover,
});

test.describe('pickMatchingCover', () => {
  test('takes a cover only from the same title and, when known, the same author', () => {
    const results = [
      candidate('Their Eyes Were Watching God', ['Zora Neale Hurston']),
      candidate('The Left Hand of Darkness: 50th Anniversary', ['Ursula K. Le Guin']),
    ];
    expect(pickMatchingCover('The Left Hand of Darkness', ['Ursula K. Le Guin'], results)).toContain('Left%20Hand');
  });

  test('a book nobody else has gets no cover rather than a stranger\'s', () => {
    const results = [candidate('Zines of the 90s', ['Some Author']), candidate('My Friend', ['Another'])];
    expect(pickMatchingCover("my friend's zine vol 2", [], results)).toBeNull();
  });

  test("a companion book with the same main title does not win over the book itself", () => {
    const results = [
      candidate("Dune: The Notebooks of Frank Herbert's Dune", ['Frank Herbert']),
      candidate('Dune', ['Frank Herbert']),
    ];
    expect(pickMatchingCover('Dune', ['Frank Herbert'], results)).toContain('/Dune.jpg');
  });

  test('same title by a different author is not this book', () => {
    expect(pickMatchingCover('Circe', ['Madeline Miller'], [candidate('Circe', ['Someone Else'])])).toBeNull();
  });
});

test.describe('rankByTitleMatch', () => {
  test('the exact title rises above unrelated popular results', () => {
    const ranked = rankByTitleMatch('tomorrow and tomorrow and tomorrow', [
      { title: 'Lessons from the Bible' },
      { title: 'Macbeth' },
      { title: 'Tomorrow, and Tomorrow, and Tomorrow' },
    ]);
    expect(ranked[0]!.title).toBe('Tomorrow, and Tomorrow, and Tomorrow');
  });

  test('among equal titles, the reader\'s language comes first (R3-04)', () => {
    const ranked = rankByTitleMatch('circe', [
      { title: 'Circe', language: 'Indonesian', id: 'id' },
      { title: 'Circe', language: 'English', id: 'en' },
    ] as never[]);
    expect(ranked.map((r: { id: string }) => r.id)).toEqual(['en', 'id']);
    // A query in another script isn't steered towards English.
    const tamil = rankByTitleMatch('பொன்னியின் செல்வன்', [
      { title: 'பொன்னியின் செல்வன்', language: 'Tamil', id: 'ta' },
      { title: 'பொன்னியின் செல்வன்', language: 'English', id: 'en' },
    ] as never[]);
    expect(tamil.map((r: { id: string }) => r.id)).toEqual(['ta', 'en']);
  });

  test('keeps the provider order among equally good matches', () => {
    const ranked = rankByTitleMatch('piranesi', [{ title: 'Piranesi', id: 1 }, { title: 'Piranesi', id: 2 }] as never[]);
    expect(ranked.map((r: { id: number }) => r.id)).toEqual([1, 2]);
  });
});

test('a book held with no author takes details only from the entries of the author search ranks first', async () => {
  const { sameBookAsFirst } = await import('../src/modules/library/library.service');
  const found = [
    { title: 'Dune', authors: ['Frank Herbert'] },
    { title: 'Dune', authors: ['Nicolas Allard'] },
    { title: 'Dune', authors: ['Frank Herbert'] },
  ];
  expect(sameBookAsFirst([], found).map((c) => c.authors[0])).toEqual(['Frank Herbert', 'Frank Herbert']);
  // With an author known, nothing is narrowed here (the same-book check already did it).
  expect(sameBookAsFirst(['Nicolas Allard'], found)).toHaveLength(3);
});
