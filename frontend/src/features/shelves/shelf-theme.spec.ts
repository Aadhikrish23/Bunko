import { expect, test } from '@playwright/test';
import { librarySummary, resolveShelfTheme } from './shelf-theme';

test.describe('shelf theme', () => {
  test('"auto" is wood all year except December', () => {
    expect(resolveShelfTheme('auto', new Date(2026, 5, 10))).toBe('wood');
    expect(resolveShelfTheme('auto', new Date(2026, 11, 24))).toBe('winter');
  });

  test('a chosen theme is used whatever the month', () => {
    expect(resolveShelfTheme('forest', new Date(2026, 11, 24))).toBe('forest');
    expect(resolveShelfTheme('wood', new Date(2026, 11, 24))).toBe('wood');
  });

  test('the summary counts books and the share finished', () => {
    expect(librarySummary([])).toBe('No books yet');
    expect(librarySummary(['FINISHED'])).toBe('1 book · 100% read');
    expect(librarySummary(['FINISHED', 'READING', 'WANT_TO_READ', 'WANT_TO_READ', 'READING', 'FINISHED'])).toBe('6 books · 33% read');
  });
});
