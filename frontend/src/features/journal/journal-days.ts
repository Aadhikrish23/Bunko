// The journal's shape: days, and within a day the books read. Sessions are listed one by one and
// never merged (SRS §12.11).

interface Sitting {
  startTime: string;
  durationSeconds: number | null;
  book: { workId: string };
}

export interface JournalBook<T> {
  workId: string;
  seconds: number;
  sessions: T[];
}

export interface JournalDay<T> {
  date: Date;
  seconds: number;
  books: JournalBook<T>[];
}

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Newest day first; inside a day, books and sessions keep the order they arrived in. */
export function groupByDay<T extends Sitting>(entries: T[]): JournalDay<T>[] {
  const days = new Map<number, JournalDay<T>>();
  for (const entry of entries) {
    // Filed by the day it ended: a reader who logs 45 minutes just after midnight chose "today", and its start would fall
    // on the day before.
    const date = dayOf(new Date(new Date(entry.startTime).getTime() + (entry.durationSeconds ?? 0) * 1000));
    let day = days.get(date.getTime());
    if (!day) days.set(date.getTime(), (day = { date, seconds: 0, books: [] }));
    let book = day.books.find((b) => b.workId === entry.book.workId);
    if (!book) day.books.push((book = { workId: entry.book.workId, seconds: 0, sessions: [] }));
    const seconds = entry.durationSeconds ?? 0;
    day.seconds += seconds;
    book.seconds += seconds;
    book.sessions.push(entry);
  }
  return [...days.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
}

export function dayHeading(date: Date, now = new Date()): string {
  const ago = Math.round((dayOf(now).getTime() - dayOf(date).getTime()) / 86_400_000);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
