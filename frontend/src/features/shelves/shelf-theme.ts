import { useState } from 'react';

// How the bookcase is finished: its wood, or a painted finish, or the winter dressing. Only a look, kept on this
// device; "auto" is the plain wood, and winter in December.

export type ShelfThemeChoice = 'auto' | 'wood' | 'forest' | 'midnight' | 'winter';
export type ShelfTheme = Exclude<ShelfThemeChoice, 'auto'>;

export const SHELF_THEMES: { value: ShelfThemeChoice; label: string }[] = [
  { value: 'auto', label: 'Seasonal' },
  { value: 'wood', label: 'Honey wood' },
  { value: 'forest', label: 'Forest' },
  { value: 'midnight', label: 'Midnight' },
  { value: 'winter', label: 'Winter lights' },
];

const KEY = 'bunko:shelf-theme';

export function resolveShelfTheme(choice: ShelfThemeChoice, now: Date = new Date()): ShelfTheme {
  if (choice !== 'auto') return choice;
  return now.getMonth() === 11 ? 'winter' : 'wood';
}

function load(): ShelfThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return SHELF_THEMES.some((t) => t.value === saved) ? (saved as ShelfThemeChoice) : 'auto';
  } catch {
    return 'auto';
  }
}

export function useShelfTheme(): { choice: ShelfThemeChoice; theme: ShelfTheme; setChoice: (next: ShelfThemeChoice) => void } {
  const [choice, setChoiceState] = useState<ShelfThemeChoice>(load);
  function setChoice(next: ShelfThemeChoice) {
    setChoiceState(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // the choice just won't be remembered
    }
  }
  return { choice, theme: resolveShelfTheme(choice), setChoice };
}

/** "6 books · 17% read": how many books, and what share of them are finished. */
export function librarySummary(statuses: string[]): string {
  const total = statuses.length;
  if (total === 0) return 'No books yet';
  const finished = statuses.filter((s) => s === 'FINISHED').length;
  return `${total} ${total === 1 ? 'book' : 'books'} · ${Math.round((finished / total) * 100)}% read`;
}
