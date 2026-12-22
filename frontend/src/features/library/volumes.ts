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
