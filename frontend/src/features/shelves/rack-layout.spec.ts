import { expect, test } from '@playwright/test';
import type { Work } from '../../lib/api/types';
import { chunkByWidth } from './rack-layout';

const works = (...ids: string[]) => ids.map((id) => ({ id }) as Work);
const ids = (racks: Work[][]) => racks.map((rack) => rack.map((w) => w.id));
const widths: Record<string, number> = { a: 40, b: 40, c: 100, d: 30, wide: 500 };
const widthOf = (w: Work) => widths[w.id] ?? 40;

test('books fill a rack by their own widths', () => {
  expect(ids(chunkByWidth(works('a', 'b', 'c', 'd'), widthOf, 100, 10))).toEqual([['a', 'b'], ['c'], ['d']]);
});

test('a book wider than the rack still gets one', () => {
  expect(ids(chunkByWidth(works('a', 'wide', 'b'), widthOf, 100, 10))).toEqual([['a'], ['wide'], ['b']]);
});

test('no books gives one empty rack', () => {
  expect(chunkByWidth([], widthOf, 100, 10)).toEqual([[]]);
});

test('an unmeasured cabinet keeps a fixed count per rack', () => {
  const nine = works('1', '2', '3', '4', '5', '6', '7', '8', '9');
  expect(chunkByWidth(nine, widthOf, 0, 10, 7).map((rack) => rack.length)).toEqual([7, 2]);
});
