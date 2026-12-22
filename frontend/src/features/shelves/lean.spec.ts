import { expect, test } from '@playwright/test';
import { leanFor } from './lean';

test('nothing leans when no book is picked out, and the picked book stands straight', () => {
  expect(leanFor(2, null)).toBe(0);
  expect(leanFor(2, 2)).toBe(0);
});

test('neighbours lean away from the picked book, the nearest ones most', () => {
  expect(leanFor(1, 2)).toBe(-1);
  expect(leanFor(3, 2)).toBe(1);
  expect(leanFor(0, 2)).toBe(-0.5);
  expect(leanFor(4, 2)).toBe(0.5);
  expect(leanFor(7, 2)).toBe(0);
});
