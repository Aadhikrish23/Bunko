import type { BookDetailsPatch } from '../../lib/api/types';

export const MAX_VOLUMES = 30;

export const volumeTitle = (title: string, n: number) => `${title.trim()}, Volume ${n}`;

type Numbered = { seriesName: string | null; seriesPosition?: number | null; volumeSet?: boolean };

/** The reader's volumes of one work, first to last. */
export function volumesOf<T extends Numbered>(works: T[], seriesName: string): T[] {
  const key = seriesName.trim().toLowerCase();
  return works
    .filter((w) => w.volumeSet && w.seriesName?.trim().toLowerCase() === key)
    .sort((a, b) => (a.seriesPosition ?? 0) - (b.seriesPosition ?? 0));
}

/** The edit form's fields, all as typed. */
export interface DetailsForm {
  title: string;
  authors: string;
  description: string;
  pageCount: string;
  publisher: string;
  firstPublishYear: string;
  seriesName: string;
  seriesPosition: string;
  volumeSet: boolean;
}

export function detailsChange(before: DetailsForm, after: DetailsForm): BookDetailsPatch {
  const patch: BookDetailsPatch = {};
  const changed = (key: keyof DetailsForm) => before[key] !== after[key];
  const text = (value: string) => value.trim() || null;
  const count = (value: string) => (parseInt(value, 10) > 0 ? parseInt(value, 10) : null);
  if (changed('title')) patch.title = text(after.title);
  if (changed('authors')) {
    const names = after.authors.split(',').map((n) => n.trim()).filter(Boolean);
    patch.authors = names.length > 0 ? names : null;
  }
  if (changed('description')) patch.description = text(after.description);
  if (changed('pageCount')) patch.pageCount = count(after.pageCount);
  if (changed('publisher')) patch.publisher = text(after.publisher);
  if (changed('firstPublishYear')) patch.firstPublishYear = count(after.firstPublishYear);
  if (changed('seriesName')) patch.seriesName = text(after.seriesName);
  if (changed('seriesPosition')) patch.seriesPosition = count(after.seriesPosition);
  if (changed('volumeSet')) patch.volumeSet = after.volumeSet || null;
  return patch;
}

const NUMBERED = /^(.*?)[\s,:–—-]*[([]?\s*(?:part|vol(?:ume)?\.?|book|பாகம்)\s*[-–—.]?\s*(\d{1,2})\s*[)\]]?\s*$/i;

/** "Ponniyin Selvan - Part 2" is volume 2 of "Ponniyin Selvan"; a title with no number is its own name. */
export function parseVolume(title: string): { base: string; number: number | null } {
  const found = NUMBERED.exec(title.trim());
  return found?.[1] ? { base: found[1].trim(), number: Number(found[2]) } : { base: title.trim(), number: null };
}

/** A shelf entry: one book, or a whole set of volumes standing as one. */
export type ShelfEntry<T> = T & { volumeIds?: string[]; volumes?: T[] };

/** Volumes of one set (two or more here) become one entry named after the set, in the first volume's place. */
export function foldVolumes<T extends Numbered & { id: string; title: string }>(works: T[]): ShelfEntry<T>[] {
  const sets = new Map<string, T[]>();
  const keyOf = (w: T) => (w.volumeSet && w.seriesName ? w.seriesName.trim().toLowerCase() : null);
  for (const work of works) {
    const key = keyOf(work);
    if (key) sets.set(key, [...(sets.get(key) ?? []), work]);
  }
  return works.flatMap((work) => {
    const key = keyOf(work);
    const set = key ? sets.get(key)! : [];
    if (set.length < 2) return [work];
    const volumes = volumesOf(set, set[0]!.seriesName!);
    if (volumes[0]!.id !== work.id) return [];
    return [{ ...work, title: work.seriesName!, volumeIds: volumes.map((v) => v.id), volumes }];
  });
}
