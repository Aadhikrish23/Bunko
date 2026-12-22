import { expect, test } from '@playwright/test';
import { bookcaseLayout } from './bookcase-layout';

test('a wide screen stands shelves three across, a phone one', () => {
  expect(bookcaseLayout(1300, 640, 'cover').columns).toBe(3);
  expect(bookcaseLayout(900, 640, 'cover').columns).toBe(2);
  expect(bookcaseLayout(360, 640, 'cover').columns).toBe(1);
});

test('a page holds only the rows that fit the height', () => {
  expect(bookcaseLayout(1300, 460, 'cover').perPage).toBe(6);
  expect(bookcaseLayout(1300, 460, 'spine').perPage).toBe(3);
  expect(bookcaseLayout(1300, 640, 'spine').perPage).toBe(6);
});

test('there is always at least one row', () => {
  expect(bookcaseLayout(1300, 0, 'spine').perPage).toBe(3);
});
