/** One board of the bookcase: the room for books and the plank under them. */
export const LEVEL_HEIGHT = 190;

/** How many bays stand side by side, and how many boards fit a page without scrolling. */
export function bookcaseLayout(width: number, height: number) {
  const columns = width >= 1080 ? 3 : width >= 700 ? 2 : 1;
  const levels = Math.max(1, Math.floor(height / LEVEL_HEIGHT));
  // The width books have on one board: less the case's sides, the uprights and the board's padding.
  const levelWidth = width ? Math.floor((width - 52) / columns) - 34 : 0;
  return { columns, levels, levelWidth, perPage: columns * levels };
}

/** Books fill a board left to right and carry on to the next. An unmeasured case keeps them on one. */
export function splitIntoLevels<T>(items: T[], widthOf: (item: T) => number, available: number, gap: number): T[][] {
  const levels: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const width = widthOf(item);
    const level = levels[levels.length - 1]!;
    if (available && level.length > 0 && used + gap + width > available) {
      levels.push([item]);
      used = width;
    } else {
      used += (level.length ? gap : 0) + width;
      level.push(item);
    }
  }
  return levels;
}
