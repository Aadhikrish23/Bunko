import { test, expect } from '@playwright/test';
import { shelfBook } from './rack-layout';

test('a spine photo gets a face of its own shape at every book height, so none of it is cut', () => {
  for (const viewMode of ['cover', 'spine'] as const) {
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      const book = shelfBook({ id, pageCount: 300 }, viewMode, 0.25);
      expect(Math.abs(book.depth / book.height - 0.25)).toBeLessThan(0.01);
    }
  }
});
