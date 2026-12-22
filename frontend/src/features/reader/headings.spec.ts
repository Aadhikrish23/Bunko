import { test, expect } from '@playwright/test';
import { showsHeading } from './headings';

test('a page number is not a chapter heading', () => {
  expect(showsHeading('Page 12')).toBe(false);
  expect(showsHeading('Chapter 1')).toBe(true);
  expect(showsHeading('Page of Swords')).toBe(true);
});
