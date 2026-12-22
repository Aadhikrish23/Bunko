import { expect, test } from '@playwright/test';
import { bookcaseLayout, splitIntoLevels } from './bookcase-layout';

test('a wide screen stands three bays side by side, a phone one', () => {
  expect(bookcaseLayout(1300, 640).columns).toBe(3);
  expect(bookcaseLayout(900, 640).columns).toBe(2);
  expect(bookcaseLayout(360, 640).columns).toBe(1);
});

test('a page holds only the boards that fit the height, and always one', () => {
  expect(bookcaseLayout(1300, 640).perPage).toBe(9);
  expect(bookcaseLayout(1300, 450).perPage).toBe(6);
  expect(bookcaseLayout(1300, 0).perPage).toBe(3);
});

test('a full board carries on to the next one instead of scrolling', () => {
  const widths = [40, 40, 100, 30, 500];
  const levels = splitIntoLevels(widths, (width) => width, 100, 10);
  expect(levels).toEqual([[40, 40], [100], [30], [500]]);
  expect(splitIntoLevels([], (width: number) => width, 100, 10)).toEqual([[]]);
});
