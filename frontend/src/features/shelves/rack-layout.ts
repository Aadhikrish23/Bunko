import type { Work } from '../../lib/api/types';
import { bookDepth, slotWidth } from './book-geometry';
import { getSpineStyle } from './spine-style';

export type ViewMode = 'cover' | 'spine';

/** How a book stands on the shelf: covers are turned enough to show the spine, spines face out. */
export function shelfBook(work: Pick<Work, 'id' | 'pageCount'>, viewMode: ViewMode, spineRatio: number | null = null) {
  const height = viewMode === 'cover' ? 136 : Math.round(getSpineStyle(work.id).heightPx * 0.68);
  const width = Math.round((height * 2) / 3);
  // A spine photo sets the face to its own shape. Drawn spines are thinned to shelf-height sizes, so taller books are not fatter too.
  const depth = bookDepth(spineRatio, work.pageCount, spineRatio ? height : 144);
  const angle = viewMode === 'cover' ? 28 : 90;
  return { height, width, depth, angle, slot: slotWidth(width, depth, angle) };
}
