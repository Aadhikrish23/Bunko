import { expect, test } from '@playwright/test';
import { dayHeading, groupByDay } from './journal-days';

const entry = (id: string, workId: string, startTime: Date, durationSeconds: number) => ({
  id,
  startTime: startTime.toISOString(),
  durationSeconds,
  book: { workId },
});
const at = (day: number, hour: number) => new Date(2026, 11, day, hour);

test('sessions gather by day, then by book, and every session stays its own', () => {
  const days = groupByDay([
    entry('a', 'emma', at(22, 21), 600),
    entry('b', 'dune', at(22, 13), 300),
    entry('c', 'emma', at(22, 8), 120),
    entry('d', 'emma', at(20, 9), 60),
  ]);
  expect(days.map((day) => day.seconds)).toEqual([1020, 60]);
  expect(days[0]!.books.map((book) => book.sessions.map((s) => s.id))).toEqual([['a', 'c'], ['b']]);
  expect(days[0]!.books[0]!.seconds).toBe(720);
});

test('a session logged late still sits on the day it was read', () => {
  const days = groupByDay([entry('old', 'emma', at(2, 9), 60), entry('new', 'dune', at(22, 9), 60)]);
  expect(days.map((day) => day.books[0]!.sessions[0]!.id)).toEqual(['new', 'old']);
});

test('a session logged just after midnight sits under today, not the evening before', () => {
  // 45 minutes ending at 00:20: it started at 23:35, but the reader logged it for today.
  const days = groupByDay([entry('late', 'dune', new Date(2026, 11, 29, 23, 35), 45 * 60)]);
  expect(days[0]!.date.getDate()).toBe(30);
});

test('recent days are named, older ones dated', () => {
  const now = at(22, 10);
  expect(dayHeading(at(22, 1), now)).toBe('Today');
  expect(dayHeading(at(21, 23), now)).toBe('Yesterday');
  expect(dayHeading(at(2, 9), now)).toContain('2026');
});
