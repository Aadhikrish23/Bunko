import type { Work } from '../../lib/api/types';

export function chunkWorks(works: Work[], size: number): Work[][] {
  if (works.length === 0) return [[]];
  const chunks: Work[][] = [];
  for (let i = 0; i < works.length; i += size) {
    chunks.push(works.slice(i, i + size));
  }
  return chunks;
}

// How many books fit across one rack's actual measured width (T-111), instead of a fixed
// covers/spines-per-row count. itemWidth/gap mirror BookSpine's own cover widths (88px/96px,
// BookSpine.tsx) and spine-style.ts's 36-48px randomized spine range (midpoint used, since each
// book's exact width varies). horizontalPadding is both layers of padding the measured width
// (T-116: one shared, unpadded page-level container, not one ResizeObserver per shelf) hasn't
// accounted for yet: each shelf's own ShelfSection wrapper (p-4, 32px) plus ShelfRow's own
// shelf-back inset (px-4 cover / px-3 spine, 32px / 24px).
export function computeBooksPerRack(cabinetWidth: number, viewMode: 'cover' | 'spine', isWideViewport: boolean): number {
  const itemWidth = viewMode === 'cover' ? (isWideViewport ? 96 : 88) : 42;
  const gap = viewMode === 'cover' ? 14 : 8;
  const horizontalPadding = viewMode === 'cover' ? 64 : 56;
  const available = cabinetWidth - horizontalPadding;
  if (available <= 0) return viewMode === 'cover' ? 7 : 14;
  return Math.max(1, Math.floor((available + gap) / (itemWidth + gap)));
}
