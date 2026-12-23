import { expect, test } from '@playwright/test';
import { resolveTheme, toChoice } from './theme';

test('dark is the default, and anything unknown saved counts as dark', () => {
  expect(toChoice(null)).toBe('dark');
  expect(toChoice('purple')).toBe('dark');
  expect(toChoice('light')).toBe('light');
});

test('"system" follows the device, a chosen theme does not', () => {
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
  expect(resolveTheme('light', true)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
});
