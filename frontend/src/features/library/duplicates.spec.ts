import { test, expect } from '@playwright/test';
import { findDuplicate } from './duplicates';

const owned = [
  { title: 'The Hobbit', authors: ['J.R.R. Tolkien'], seriesName: null },
  { title: 'பொன்னியின் செல்வன், Volume 1', authors: ['Kalki'], seriesName: 'பொன்னியின் செல்வன்' },
];

test('the same book is recognised however its title is typed', () => {
  expect(findDuplicate(owned, 'hobbit', ['Tolkien'])?.title).toBe('The Hobbit');
  expect(findDuplicate(owned, 'The Hobbit!', [])?.title).toBe('The Hobbit');
});

test('another author’s book of the same name is not a duplicate', () => {
  expect(findDuplicate(owned, 'The Hobbit', ['Somebody Else'])).toBeUndefined();
});

test('a work already held in volumes counts', () => {
  expect(findDuplicate(owned, 'பொன்னியின் செல்வன்', ['Kalki'])).toBeDefined();
  expect(findDuplicate(owned, 'Sivagamiyin Sabatham', ['Kalki'])).toBeUndefined();
});
