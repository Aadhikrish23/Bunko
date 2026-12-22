import { expect, test } from '@playwright/test';
import { fitWithin, isUsableQuad, outputSize, rotateQuad, warp, type Quad } from './homography';

const rect = (w: number, h: number): Quad => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

// A 40x40 image whose red channel is x*6 and green is y*6, so a pixel says where it came from.
function gradient() {
  const data = new Uint8ClampedArray(40 * 40 * 4);
  for (let y = 0; y < 40; y += 1)
    for (let x = 0; x < 40; x += 1) data.set([x * 6, y * 6, 0, 255], (y * 40 + x) * 4);
  return { data, width: 40, height: 40 };
}
const pixel = (img: { data: Uint8ClampedArray; width: number }, x: number, y: number) =>
  Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 2));

test('a square quad is an identity crop', () => {
  const out = warp(gradient(), rect(40, 40), 40, 40);
  expect(pixel(out, 0, 0)).toEqual([0, 0]);
  expect(pixel(out, 20, 10)).toEqual([120, 60]);
});

test("a tilted quad's corners land on the output corners", () => {
  const quad: Quad = [
    { x: 10, y: 4 },
    { x: 30, y: 8 },
    { x: 36, y: 36 },
    { x: 4, y: 30 },
  ];
  const out = warp(gradient(), quad, 100, 100);
  const near = (at: number[], x: number, y: number) => {
    expect(Math.abs(at[0]! - x * 6)).toBeLessThanOrEqual(4);
    expect(Math.abs(at[1]! - y * 6)).toBeLessThanOrEqual(4);
  };
  near(pixel(out, 0, 0), 10, 4);
  near(pixel(out, 99, 0), 30, 8);
  near(pixel(out, 99, 99), 36, 36);
  near(pixel(out, 0, 99), 4, 30);
});

test('a bow-tie, a line and an anticlockwise quad are unusable', () => {
  const [a, b, c, d] = rect(100, 100);
  expect(isUsableQuad([a, b, c, d])).toBe(true);
  expect(isUsableQuad([a, c, b, d])).toBe(false);
  expect(isUsableQuad([a, b, { x: 200, y: 0 }, { x: 300, y: 0 }])).toBe(false);
  expect(isUsableQuad([a, d, c, b])).toBe(false);
});

test('covers come out 600x900 and a spine keeps its shape, 40 to 300 wide', () => {
  expect(outputSize(rect(400, 500), 'cover')).toEqual({ width: 600, height: 900 });
  expect(outputSize(rect(400, 500), 'back')).toEqual({ width: 600, height: 900 });
  expect(outputSize(rect(100, 900), 'spine')).toEqual({ width: 100, height: 900 });
  expect(outputSize(rect(900, 900), 'spine')).toEqual({ width: 300, height: 900 });
  expect(outputSize(rect(5, 900), 'spine')).toEqual({ width: 40, height: 900 });
});

test('a very large photo is scaled down to 2400', () => {
  expect(fitWithin(8000, 6000)).toEqual({ width: 2400, height: 1800 });
  expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
});

test('rotating four times returns the same corners', () => {
  const quad: Quad = [
    { x: 1, y: 2 },
    { x: 30, y: 3 },
    { x: 31, y: 50 },
    { x: 2, y: 49 },
  ];
  let turned = quad;
  let [w, h] = [40, 60];
  for (let i = 0; i < 4; i += 1) {
    turned = rotateQuad(turned, w, h);
    [w, h] = [h, w];
    expect(isUsableQuad(turned)).toBe(true);
  }
  expect(turned).toEqual(quad);
});
