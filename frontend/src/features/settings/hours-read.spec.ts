import { test, expect } from '@playwright/test';
import { hoursRead } from './hours-read';

test.describe('hoursRead', () => {
  test('30 minutes is half an hour, not one', () => {
    expect(hoursRead(30)).toBe(0.5);
    expect(hoursRead(90)).toBe(1.5);
    expect(hoursRead(0)).toBe(0);
  });
  test('from ten hours up, whole hours', () => {
    expect(hoursRead(600)).toBe(10);
    expect(hoursRead(645)).toBe(11);
  });
});
