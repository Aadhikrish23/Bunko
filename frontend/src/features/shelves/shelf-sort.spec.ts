import { test, expect } from '@playwright/test';
import type { Work } from '../../lib/api/types';
import { sortWorksForOption } from './shelf-sort';

function mockWork(overrides: Partial<Work> & { id: string }): Work {
  return {
    title: 'Untitled',
    authors: ['Test Author'],
    status: 'READING',
    finishedAt: null,
    editions: [],
    journeyId: null,
    genres: [],
    seriesName: null,
    shelfIds: [],
    coverImageUrl: null,
    spineImageUrl: null,
    description: null,
    seriesWorks: [],
    addedAt: '2026-01-01T00:00:00.000Z',
    rating: null,
    ...overrides,
  };
}

test.describe('sortWorksForOption', () => {
  test('title sorts alphabetically, leaving out a leading article', () => {
    const works = [mockWork({ id: 'a', title: 'A Study in Scarlet' }), mockWork({ id: 'b', title: 'Six of Crows' }), mockWork({ id: 'c', title: 'The Hobbit' })];
    expect(sortWorksForOption(works, 'title').map((w) => w.id)).toEqual(['c', 'b', 'a']);
  });

  test('author sorts by the first listed author', () => {
    const works = [mockWork({ id: 'b', authors: ['Bardugo'] }), mockWork({ id: 'a', authors: ['Austen'] })];
    expect(sortWorksForOption(works, 'author').map((w) => w.id)).toEqual(['a', 'b']);
  });

  test('author sorts by surname, not first name (R12-04)', () => {
    const works = [
      mockWork({ id: 'miller', authors: ['Madeline Miller'] }),
      mockWork({ id: 'clarke', authors: ['Susanna Clarke'] }),
      mockWork({ id: 'bunko', authors: ['Bunko Sample Press'] }),
    ];
    expect(sortWorksForOption(works, 'author').map((w) => w.id)).toEqual(['clarke', 'miller', 'bunko']);
  });

  test('a particle before the last word stays with the surname (R13-08)', () => {
    const works = [
      mockWork({ id: 'herbert', authors: ['Frank Herbert'] }),
      mockWork({ id: 'leguin', authors: ['Ursula K. Le Guin'] }),
      mockWork({ id: 'kafka', authors: ['Franz Kafka'] }),
    ];
    expect(sortWorksForOption(works, 'author').map((w) => w.id)).toEqual(['herbert', 'kafka', 'leguin']);
  });

  test('addedAt sorts newest first', () => {
    const works = [
      mockWork({ id: 'old', addedAt: '2025-01-01T00:00:00.000Z' }),
      mockWork({ id: 'new', addedAt: '2026-01-01T00:00:00.000Z' }),
    ];
    expect(sortWorksForOption(works, 'addedAt').map((w) => w.id)).toEqual(['new', 'old']);
  });

  test('status sorts Reading, then Want to Read, then Finished, then Did Not Finish', () => {
    const works = [
      mockWork({ id: 'finished', status: 'FINISHED' }),
      mockWork({ id: 'dnf', status: 'DID_NOT_FINISH' }),
      mockWork({ id: 'reading', status: 'READING' }),
      mockWork({ id: 'want', status: 'WANT_TO_READ' }),
    ];
    expect(sortWorksForOption(works, 'status').map((w) => w.id)).toEqual(['reading', 'want', 'finished', 'dnf']);
  });

  test('rating sorts highest first, with unrated books last', () => {
    const works = [
      mockWork({ id: 'unrated', rating: null }),
      mockWork({ id: 'three', rating: 3 }),
      mockWork({ id: 'five', rating: 5 }),
    ];
    expect(sortWorksForOption(works, 'rating').map((w) => w.id)).toEqual(['five', 'three', 'unrated']);
  });
});

test.describe('titleSortKey', () => {
  test('a leading article does not count, and a title that merely starts with one does', async () => {
    const { titleSortKey } = await import('./shelf-sort');
    expect(titleSortKey('The Lantern Keeper')).toBe('Lantern Keeper');
    expect(titleSortKey('A Little Life')).toBe('Little Life');
    expect(titleSortKey('Anathem')).toBe('Anathem');
    expect(titleSortKey('Theory of Everything')).toBe('Theory of Everything');
  });
});
