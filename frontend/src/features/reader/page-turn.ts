// Which pages an open book shows, and whether a change of page is a turn or a jump.

export interface Spread {
  left: number | null;
  right: number | null;
}

/** The pages in view at `index`. With a cover, page 0 stands alone and pairs start at 1. */
export function spreadAt(index: number, perView: number, count: number, hasCover: boolean): Spread {
  if (perView === 1) return { left: null, right: index };
  if (hasCover && index === 0) return { left: null, right: 0 };
  const left = hasCover ? index - ((index - 1) % 2) : index - (index % 2);
  return { left, right: left + 1 < count ? left + 1 : null };
}

export function turnDirection(from: number, to: number, perView: number): 'forward' | 'back' | null {
  if (from === to || Math.abs(to - from) > perView) return null;
  return to > from ? 'forward' : 'back';
}
