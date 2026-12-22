// Dark by default, light or "follow the device" if the reader chooses. index.html applies the saved
// choice before the first paint with the same rules.

import { themeRoot } from './host';

export type ThemeChoice = 'dark' | 'light' | 'system';

export const THEME_KEY = 'bunko:theme';

export function toChoice(saved: string | null): ThemeChoice {
  return saved === 'light' || saved === 'system' ? saved : 'dark';
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): 'dark' | 'light' {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice;
}

export function readTheme(): ThemeChoice {
  try {
    return toChoice(localStorage.getItem(THEME_KEY));
  } catch {
    return 'dark';
  }
}

export function paint(choice: ThemeChoice) {
  themeRoot().dataset.theme = resolveTheme(choice, window.matchMedia('(prefers-color-scheme: dark)').matches);
}

const listeners = new Set<() => void>();

export function setTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
  paint(choice);
  listeners.forEach((listener) => listener());
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const follow = () => paint(readTheme());
  media.addEventListener('change', follow);
  return () => {
    listeners.delete(listener);
    media.removeEventListener('change', follow);
  };
}
