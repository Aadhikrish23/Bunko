import { test, expect } from '@playwright/test';
import { droppedFromSet } from './combine';
import type { Work } from '../../lib/api/types';

const w = (id: string, over: Partial<Work> = {}) => ({ id, title: id, seriesName: 'Velpari', volumeSet: true, ...over }) as Work;

test('a volume unticked from a set leaves it', () => {
  const all = [w('1'), w('2'), w('3'), w('other', { seriesName: 'Else' })];
  expect(droppedFromSet(all[0]!, all, (book) => book.id !== '3').map((b) => b.id)).toEqual(['3']);
  expect(droppedFromSet(w('1', { volumeSet: false }), all, () => false)).toEqual([]);
});
