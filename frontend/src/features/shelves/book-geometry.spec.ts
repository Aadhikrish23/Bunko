import { expect, test } from '@playwright/test';
import { bookDepth, slotWidth } from './book-geometry';

test("a spine photo's shape wins over the page count", () => {
  expect(bookDepth(0.25, 1000, 144)).toBe(36);
});

test('art that is not spine shaped is ignored', () => {
  expect(bookDepth(1, 0, 144)).toBe(36);
});

test('page count maps into 26 to 64', () => {
  expect(bookDepth(null, 1, 144)).toBe(26);
  expect(bookDepth(null, 500, 144)).toBe(45);
  expect(bookDepth(null, 5000, 144)).toBe(64);
});

test('no information gives 36, scaled with the book', () => {
  expect(bookDepth(null, null, 144)).toBe(36);
  expect(bookDepth(null, 0, 144)).toBe(36);
  expect(bookDepth(null, undefined, 288)).toBe(72);
});

test('a slot is the cover face on, the thickness spine on', () => {
  expect(slotWidth(96, 40, 0)).toBe(96);
  expect(slotWidth(96, 40, 90)).toBe(40);
  expect(slotWidth(96, 40, 30)).toBe(103);
});
