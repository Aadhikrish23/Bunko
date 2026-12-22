import type { Work } from '../../lib/api/types';
import { bookDepth, slotWidth } from './book-geometry';
import { getSpineStyle } from './spine-style';

export type ViewMode = 'cover' | 'spine';

export const RACK_GAP: Record<ViewMode, number> = { cover: 14, spine: 8 };
// Padding the measured width of the whole bookcase hasn't accounted for: the section's and the row's own.
const RACK_PADDING: Record<ViewMode, number> = { cover: 80, spine: 128 };
const UNMEASURED_COUNT: Record<ViewMode, number> = { cover: 7, spine: 14 };

/** How a book stands on the shelf: covers are turned enough to show the spine, spines face out. */
export function shelfBook(work: Pick<Work, 'id' | 'pageCount'>, viewMode: ViewMode, spineRatio: number | null = null) {
  const height = viewMode === 'cover' ? 144 : getSpineStyle(work.id).heightPx;
  const width = Math.round((height * 2) / 3);
  // Spine-on books are thinned to their shelf-height sizes, so taller ones are not fatter too.
  const depth = bookDepth(spineRatio, work.pageCount, 144);
  const angle = viewMode === 'cover' ? 28 : 90;
  return { height, width, depth, angle, slot: slotWidth(width, depth, angle) };
}

export function chunkByWidth(
  works: Work[],
  widthOf: (work: Work) => number,
  available: number,
  gap: number,
  perRackIfUnmeasured = UNMEASURED_COUNT.cover,
): Work[][] {
  const racks: Work[][] = [[]];
  let used = 0;
  for (const work of works) {
    const rack = racks[racks.length - 1]!;
    const width = widthOf(work);
    const full = available > 0 ? used + gap + width > available : rack.length >= perRackIfUnmeasured;
    if (rack.length > 0 && full) {
      racks.push([work]);
      used = width;
    } else {
      used += (rack.length > 0 ? gap : 0) + width;
      rack.push(work);
    }
  }
  return racks;
}

export function rackWorks(works: Work[], viewMode: ViewMode, cabinetWidth: number): Work[][] {
  return chunkByWidth(
    works,
    (work) => shelfBook(work, viewMode).slot,
    cabinetWidth - RACK_PADDING[viewMode],
    RACK_GAP[viewMode],
    UNMEASURED_COUNT[viewMode],
  );
}
