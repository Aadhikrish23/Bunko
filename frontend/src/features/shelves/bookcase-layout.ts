/** One board of a rack: the room for books and the plank under them. */
export const LEVEL_HEIGHT = 190;
/** The space between two racks. */
export const RACK_GAP = 14;

/**
 * How many racks stand side by side, and how many boards tall one can be without scrolling.
 * A flowing bookcase (a phone's) is one column, each rack as tall as its books need.
 */
export function bookcaseLayout(width: number, height: number, flows = false) {
  const columns = flows ? 1 : width >= 1080 ? 3 : width >= 700 ? 2 : 1;
  // A rack also has its name board and its base.
  const maxBoards = flows ? Infinity : Math.max(1, Math.floor((height - 30) / LEVEL_HEIGHT));
  // The width books have on one board: less the rack's sides and the board's padding.
  const levelWidth = width ? Math.floor((width - (columns - 1) * RACK_GAP) / columns) - 58 : 0;
  return { columns, maxBoards, levelWidth };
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

/** A shelf's boards, stacked into racks. A rack has `minBoards` at least, where the screen allows. */
export function splitIntoRacks<T>(levels: T[][], maxBoards: number, minBoards = 2): T[][][] {
  const racks: T[][][] = [];
  for (let at = 0; at < levels.length; at += maxBoards) {
    const rack = levels.slice(at, at + maxBoards);
    while (rack.length < Math.min(minBoards, maxBoards)) rack.push([]);
    racks.push(rack);
  }
  return racks;
}
