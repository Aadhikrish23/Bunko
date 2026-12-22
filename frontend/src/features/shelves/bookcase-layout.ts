import type { ViewMode } from './rack-layout';

/** The height of one shelf in the case: name rail, books and plank, plus the gap under it. */
export const COMPARTMENT_HEIGHT: Record<ViewMode, number> = { cover: 222, spine: 310 };

/** How many shelves stand side by side, and how many fit a page without scrolling. */
export function bookcaseLayout(width: number, height: number, viewMode: ViewMode) {
  const columns = width >= 1080 ? 3 : width >= 700 ? 2 : 1;
  const rows = Math.max(1, Math.floor(height / COMPARTMENT_HEIGHT[viewMode]));
  return { columns, perPage: columns * rows };
}
