import { test, expect } from '@playwright/test';
import { spreadAt, turnDirection } from './page-turn';

test.describe('spreadAt', () => {
  test('two pages of an open book; the cover stands alone on the right', () => {
    expect(spreadAt(1, 2, 10, true)).toEqual({ left: 1, right: 2 });
    expect(spreadAt(2, 2, 10, true)).toEqual({ left: 1, right: 2 });
    expect(spreadAt(0, 2, 10, true)).toEqual({ left: null, right: 0 });
    expect(spreadAt(3, 2, 10, false)).toEqual({ left: 2, right: 3 });
  });

  test('a last page on its own has a blank facing page; a phone shows one', () => {
    expect(spreadAt(9, 2, 10, true)).toEqual({ left: 9, right: null });
    expect(spreadAt(4, 1, 10, false)).toEqual({ left: null, right: 4 });
  });
});

test.describe('turnDirection', () => {
  test('only the next or previous view turns; a jump does not', () => {
    expect(turnDirection(1, 3, 2)).toBe('forward');
    expect(turnDirection(3, 1, 2)).toBe('back');
    expect(turnDirection(0, 1, 2)).toBe('forward');
    expect(turnDirection(1, 41, 2)).toBeNull();
    expect(turnDirection(3, 3, 2)).toBeNull();
  });
});
