/**
 * How far a book leans aside while another on its rack is picked out: -1 is fully to the left, 1
 * fully to the right, 0 upright. The nearest neighbours give the most room.
 */
export function leanFor(index: number, active: number | null): number {
  if (active === null || index === active) return 0;
  const distance = Math.abs(index - active);
  if (distance > 2) return 0;
  return Math.sign(index - active) * (distance === 1 ? 1 : 0.5);
}

/** The same, for a book being dragged: the books either side of the gap (before `gap`) make room. */
export function partFor(index: number, gap: number | null): number {
  if (gap === null) return 0;
  const distance = index < gap ? gap - index : index - gap + 1;
  if (distance > 2) return 0;
  return (index < gap ? -1 : 1) * (distance === 1 ? 1 : 0.5);
}
