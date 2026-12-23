import { expect, test } from '@playwright/test';
import { bookcaseLayout, splitIntoLevels, splitIntoRacks } from './bookcase-layout';

test('a wide screen stands three racks side by side, a phone one', () => {
  expect(bookcaseLayout(1300, 640).columns).toBe(3);
  expect(bookcaseLayout(900, 640).columns).toBe(2);
  expect(bookcaseLayout(360, 640).columns).toBe(1);
});

test('a rack is as tall as the screen allows, and at least one board', () => {
  expect(bookcaseLayout(1300, 640).maxBoards).toBe(3);
  expect(bookcaseLayout(1300, 450).maxBoards).toBe(2);
  expect(bookcaseLayout(1300, 0).maxBoards).toBe(1);
});

test('a full board carries on to the next one instead of scrolling', () => {
  const widths = [40, 40, 100, 30, 500];
  expect(splitIntoLevels(widths, (width) => width, 100, 10)).toEqual([[40, 40], [100], [30], [500]]);
  expect(splitIntoLevels([], (width: number) => width, 100, 10)).toEqual([[]]);
});

test('a shelf is one rack with the boards it needs, two at least', () => {
  expect(splitIntoRacks([['a']], 3)).toEqual([[['a'], []]]);
  expect(splitIntoRacks([['a'], ['b'], ['c']], 3)).toEqual([[['a'], ['b'], ['c']]]);
});

test('a shelf too tall for the screen stands a second rack beside the first', () => {
  expect(splitIntoRacks([['a'], ['b'], ['c'], ['d']], 3)).toEqual([[['a'], ['b'], ['c']], [['d'], []]]);
  expect(splitIntoRacks([['a'], ['b']], 1)).toEqual([[['a']], [['b']]]);
});

test('on a phone a shelf is one rack, however many boards, with no spare board', () => {
  expect(splitIntoRacks([['a']], Infinity, 1)).toEqual([[['a']]]);
  expect(splitIntoRacks([['a'], ['b'], ['c'], ['d']], Infinity, 1)).toEqual([[['a'], ['b'], ['c'], ['d']]]);
});

test('a flowing bookcase is one column of racks as tall as they need to be', () => {
  expect(bookcaseLayout(800, 200, true)).toEqual({ columns: 1, maxBoards: Infinity, levelWidth: 742 });
});
