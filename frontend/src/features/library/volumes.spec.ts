import { test, expect } from '@playwright/test';
import { MAX_VOLUMES, detailsChange, volumeTitle, volumesOf } from './volumes';

test('volume titles are numbered', () => {
  expect(volumeTitle(' Velpari ', 2)).toBe('Velpari, Volume 2');
});

test('volumes of a set are this series only, in order', () => {
  const work = (id: string, seriesName: string, seriesPosition: number | null, volumeSet = true) => ({ id, seriesName, seriesPosition, volumeSet });
  const all = [work('b', 'Velpari', 2), work('x', 'Dune', 1), work('a', 'velpari', 1), work('n', 'Velpari', null, false)];
  expect(volumesOf(all, 'Velpari').map((w) => w.id)).toEqual(['a', 'b']);
  expect(MAX_VOLUMES).toBeGreaterThanOrEqual(12);
});

test('an edit sends only what changed, and an emptied field goes back to the original', () => {
  const before = { title: 'Old', authors: 'Kalki', description: 'Text', pageCount: '', publisher: 'P', firstPublishYear: '', seriesName: '', seriesPosition: '', volumeSet: false };
  const after = { ...before, title: 'New', authors: 'Kalki, R. Krishnamurthy', description: '', pageCount: '320' };
  expect(detailsChange(before, after)).toEqual({ title: 'New', authors: ['Kalki', 'R. Krishnamurthy'], description: null, pageCount: 320 });
  expect(detailsChange(before, before)).toEqual({});
});
