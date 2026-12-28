import { test, expect } from '@playwright/test';
import { deepen, spineColorFromPixels } from './cover-color';

const pixels = (rgb: [number, number, number], n = 20) => Uint8ClampedArray.from(Array.from({ length: n }, () => [...rgb, 255]).flat());

test.describe('spine colour from a cover', () => {
  test('a red cover gives a deep red, not a light one', () => {
    const color = spineColorFromPixels(pixels([220, 40, 40]))!;
    const [, h, s, l] = /hsl\((\d+) (\d+)% (\d+)%\)/.exec(color)!.map(Number) as number[];
    expect(h! <= 5 || h! >= 355).toBe(true);
    expect(l!).toBeLessThanOrEqual(32);
    expect(s!).toBeGreaterThanOrEqual(20);
  });

  test('a white page with a small blue mark leans blue', () => {
    const data = Uint8ClampedArray.from([...pixels([250, 250, 250], 18), ...pixels([30, 60, 200], 2)]);
    const [, h] = /hsl\((\d+)/.exec(spineColorFromPixels(data)!)!.map(Number) as number[];
    expect(h!).toBeGreaterThan(190);
    expect(h!).toBeLessThan(250);
  });

  test('transparent pixels are ignored; nothing left gives no colour', () => {
    expect(spineColorFromPixels(Uint8ClampedArray.from([10, 10, 10, 0, 20, 20, 20, 0]))).toBeNull();
  });

  test('white and black both end up inside the readable band', () => {
    for (const rgb of [[255, 255, 255], [0, 0, 0]] as const) {
      const l = Number(/(\d+)%\)$/.exec(deepen(rgb[0], rgb[1], rgb[2]))![1]);
      expect(l).toBeGreaterThanOrEqual(17);
      expect(l).toBeLessThanOrEqual(32);
    }
  });
});
