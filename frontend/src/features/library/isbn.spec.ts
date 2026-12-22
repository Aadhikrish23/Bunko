import { test, expect } from '@playwright/test';
import { isbnFrom } from './isbn';

test('a book barcode is read as its ISBN', () => {
  expect(isbnFrom('9780141439518')).toBe('9780141439518');
  expect(isbnFrom('978-0-14-143951-8')).toBe('9780141439518');
  expect(isbnFrom('9791032305690')).toBe('9791032305690');
});

test('other barcodes and misreads are ignored', () => {
  expect(isbnFrom('5901234123457')).toBeNull(); // a grocery EAN
  expect(isbnFrom('9780141439519')).toBeNull(); // wrong check digit
  expect(isbnFrom('12345')).toBeNull();
});
