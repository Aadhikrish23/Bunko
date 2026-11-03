import { test, expect } from '@playwright/test';
import type { ReadingStatus, Work } from '../../lib/api/types';
import { filterShelfWorks } from './shelf-filter';

function work(id: string, title: string, status: ReadingStatus, authors = ['Test Author']): Work {
  return {
    id,
    title,
    authors,
    status,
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
  };
}

const dune = work('1', 'Dune', 'READING', ['Frank Herbert']);
const circe = work('2', 'Circe', 'FINISHED', ['Madeline Miller']);

test.describe('filterShelfWorks (R11-02)', () => {
  test('no filters keeps everything', () => {
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'all', '')).toEqual([dune, circe]);
  });

  test('the status filter narrows the shelf', () => {
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'FINISHED', '')).toEqual([circe]);
  });

  test('a query matches titles and authors, case-insensitively', () => {
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'all', 'DUN')).toEqual([dune]);
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'all', 'miller')).toEqual([circe]);
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'all', 'pirnasi')).toEqual([]);
  });

  test('a query matching the shelf name keeps all its books, still subject to the status filter', () => {
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'all', 'sci')).toEqual([dune, circe]);
    expect(filterShelfWorks([dune, circe], 'Sci-Fi', 'READING', 'sci')).toEqual([dune]);
  });
});
