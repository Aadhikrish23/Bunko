// Straightens the four-cornered shape a reader marks on a photo into a flat rectangle.

export type Point = { x: number; y: number };
/** Top-left, top-right, bottom-right, bottom-left, in source pixels. */
export type Quad = [Point, Point, Point, Point];
export type PhotoKind = 'cover' | 'spine' | 'back';

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const HEIGHT = 900;
const COVER_WIDTH = 600;
const SPINE_MIN_WIDTH = 40;
const SPINE_MAX_WIDTH = 300;
const MIN_AREA = 400;

/** Convex, clockwise and big enough to hold a picture. */
export function isUsableQuad(q: Quad): boolean {
  let area = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    // Every turn goes the same way (clockwise, as y points down), else it folds over itself.
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2 >= MIN_AREA;
}

const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export function outputSize([tl, tr, br, bl]: Quad, kind: PhotoKind): { width: number; height: number } {
  if (kind !== 'spine') return { width: COVER_WIDTH, height: HEIGHT };
  const across = length(tl, tr) + length(bl, br);
  const down = length(tl, bl) + length(tr, br);
  const width = Math.round((across / down) * HEIGHT);
  return { width: Math.min(SPINE_MAX_WIDTH, Math.max(SPINE_MIN_WIDTH, width)), height: HEIGHT };
}

export function fitWithin(width: number, height: number, max = 2400): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** The same corners after the photo (width x height) is turned 90 degrees clockwise. */
export function rotateQuad([tl, tr, br, bl]: Quad, _width: number, height: number): Quad {
  const turn = (p: Point): Point => ({ x: height - p.y, y: p.x });
  return [turn(bl), turn(tl), turn(tr), turn(br)];
}

function solve(rows: number[][]): number[] {
  const n = rows.length;
  for (let col = 0; col < n; col += 1) {
    let best = col;
    for (let r = col + 1; r < n; r += 1) if (Math.abs(rows[r]![col]!) > Math.abs(rows[best]![col]!)) best = r;
    [rows[col], rows[best]] = [rows[best]!, rows[col]!];
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = rows[r]![col]! / rows[col]![col]!;
      for (let c = col; c <= n; c += 1) rows[r]![c]! -= factor * rows[col]![c]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/** For each output pixel, find where it came from in the photo and blend the four pixels around it. */
export function warp(src: Pixels, quad: Quad, width: number, height: number): Pixels {
  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const rows = corners.flatMap(([u, v], i) => {
    const { x, y } = quad[i]!;
    return [
      [u!, v!, 1, 0, 0, 0, -u! * x, -v! * x, x],
      [0, 0, 0, u!, v!, 1, -u! * y, -v! * y, y],
    ];
  });
  const [a, b, c, d, e, f, g, h] = solve(rows) as [number, number, number, number, number, number, number, number];

  const out = new Uint8ClampedArray(width * height * 4);
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      const w = g * u + h * v + 1;
      const x = Math.min(src.width - 1, Math.max(0, (a * u + b * v + c) / w));
      const y = Math.min(src.height - 1, Math.max(0, (d * u + e * v + f) / w));
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const x1 = Math.min(src.width - 1, x0 + 1);
      const y1 = Math.min(src.height - 1, y0 + 1);
      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const o = (v * width + u) * 4;
      for (let k = 0; k < 4; k += 1) {
        const top = src.data[i00 + k]! * (1 - fx) + src.data[i10 + k]! * fx;
        const bottom = src.data[i01 + k]! * (1 - fx) + src.data[i11 + k]! * fx;
        out[o + k] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { data: out, width, height };
}
