// Sizes of a 3D book. The pixel limits are for a book at shelf height and scale with it.

const SHELF_HEIGHT = 144;
const MIN_DEPTH = 26;
const MAX_DEPTH = 64;
const DEFAULT_DEPTH = 36;
// The widest a spine photo can be for its height (300 by 900); wider art is not a spine's shape.
const WIDEST_SPINE = 0.34;

export function bookDepth(spineRatio: number | null, pageCount: number | null | undefined, height: number): number {
  const scale = height / SHELF_HEIGHT;
  const clamp = (depth: number) => Math.round(Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, depth)) * scale);
  if (spineRatio && spineRatio <= WIDEST_SPINE) return clamp(spineRatio * SHELF_HEIGHT);
  if (pageCount) return clamp(MIN_DEPTH + (pageCount / 1000) * (MAX_DEPTH - MIN_DEPTH));
  return clamp(DEFAULT_DEPTH);
}

/** The width a book turned by angleDeg takes up (0 is front on, 90 is spine on). */
export function slotWidth(coverWidth: number, depth: number, angleDeg: number): number {
  const angle = (angleDeg * Math.PI) / 180;
  return Math.round(coverWidth * Math.abs(Math.cos(angle)) + depth * Math.abs(Math.sin(angle)));
}
