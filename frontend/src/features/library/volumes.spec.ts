import { test, expect } from '@playwright/test';
import { MAX_VOLUMES, detailsChange, foldVolumes, parseVolume, volumeTitle, volumesOf } from './volumes';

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

test('a volume number and the set name are read from a title', () => {
  expect(parseVolume('Ponniyin Selvan - Part 2')).toEqual({ base: 'Ponniyin Selvan', number: 2 });
  expect(parseVolume('Velpari, Volume 10')).toEqual({ base: 'Velpari', number: 10 });
  expect(parseVolume('பொன்னியின் செல்வன் பாகம் - 3')).toEqual({ base: 'பொன்னியின் செல்வன்', number: 3 });
  expect(parseVolume('Sivagamiyin Sabatham')).toEqual({ base: 'Sivagamiyin Sabatham', number: null });
});

test('the volumes of a set fold into one entry, where the first volume stands', () => {
  const work = (id: string, seriesName: string | null, seriesPosition: number | null, volumeSet = true) => ({ id, title: id, seriesName, seriesPosition, volumeSet });
  const folded = foldVolumes([work('v2', 'PS', 2), work('other', null, null, false), work('v1', 'ps', 1), work('lone', 'Velpari', 1)]);
  expect(folded.map((w) => [w.id, w.title, w.volumeIds?.length ?? 0])).toEqual([
    ['other', 'other', 0],
    ['v1', 'ps', 2],
    ['lone', 'lone', 0],
  ]);
  expect(folded[1]!.volumeIds).toEqual(['v1', 'v2']);
});
