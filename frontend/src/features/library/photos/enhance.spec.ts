import { test, expect } from '@playwright/test';
import { brighten } from './enhance';

const image = (...rgb: [number, number, number][]) => new Uint8ClampedArray(rgb.flatMap(([r, g, b]) => [r, g, b, 255]));

test('a flat, dim photo is spread to fuller contrast', () => {
  const data = image([60, 60, 60], [110, 110, 110], [160, 160, 160]);
  brighten(data);
  expect(data[0]).toBeLessThan(30);
  expect(data[8]).toBeGreaterThan(210);
});

test('colours get richer without changing which colour leads', () => {
  const data = image([40, 40, 40], [110, 140, 100], [200, 200, 200]);
  brighten(data);
  const [r, g, b] = [data[4]!, data[5]!, data[6]!];
  expect(g).toBeGreaterThan(r);
  expect(r).toBeGreaterThan(b);
  expect(g - b).toBeGreaterThan(40);
});

test('a plain single-tone photo is not blown out', () => {
  const data = image([120, 120, 120], [128, 128, 128]);
  brighten(data);
  expect(data[0]).toBeGreaterThan(80);
  expect(data[4]).toBeLessThan(180);
});
