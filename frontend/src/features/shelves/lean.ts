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
