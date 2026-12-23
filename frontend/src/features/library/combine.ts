import type { Work } from '../../lib/api/types';

const key = (name: string | null | undefined) => (name ?? '').trim().toLowerCase();

/** The books that were volumes of the same work as `work` and are no longer ticked. */
export function droppedFromSet(work: Work, all: Work[], isPicked: (w: Work) => boolean): Work[] {
  if (!work.volumeSet) return [];
  return all.filter((w) => w.volumeSet && key(w.seriesName) === key(work.seriesName) && !isPicked(w));
}
