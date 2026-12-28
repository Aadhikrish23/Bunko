// Reads the library export Goodreads gives a reader (My Books -> Import and export -> Export Library).
// Goodreads has no public API any more, so this file is the whole "integration": the reader's own export, nothing scraped.

export type ImportStatus = 'WANT_TO_READ' | 'READING' | 'FINISHED' | 'DID_NOT_FINISH';

export interface GoodreadsBook {
  goodreadsId: string | null;
  title: string;
  seriesName: string | null;
  authors: string[];
  publisher: string | null;
  pageCount: number | null;
  firstPublishYear: number | null;
  status: ImportStatus;
  /** The first of the reader's own Goodreads shelves (a book here sits on one shelf), as a shelf name. */
  shelf: string | null;
  finishedAt: string | null; // ISO date
  rating: number | null; // 1-5
  review: string | null;
}

// RFC 4180: quoted fields may hold commas, doubled quotes and line breaks.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

// Title (Series Name, #3)  ->  title + series. A parenthesis without "#n" is part of the title.
export function splitSeries(raw: string): { title: string; seriesName: string | null } {
  const m = /^(.*\S)\s+\(([^()]*?),?\s*#[\d.]+[^()]*\)\s*$/.exec(raw.trim());
  if (!m) return { title: raw.trim(), seriesName: null };
  const series = m[2]!.trim();
  return { title: m[1]!.trim(), seriesName: series || null };
}

function toInt(v: string | undefined): number | null {
  const n = Number.parseInt((v ?? '').trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Goodreads writes dates as 2023/05/14.
function toIsoDate(v: string | undefined): string | null {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec((v ?? '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Goodreads's own shelves and the DNF markers are not the reader's shelves; the rest are, written "sci-fi-favourites".
const OWN_SHELVES = new Set(['read', 'to-read', 'currently-reading', 'dnf', 'did-not-finish', 'did-not-finish-dnf', 'abandoned']);
export function shelfName(raw: string): string | null {
  const slug = raw.trim().toLowerCase();
  if (!slug || OWN_SHELVES.has(slug)) return null;
  const words = slug.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 80) : null;
}

export function parseGoodreadsCsv(text: string): GoodreadsBook[] {
  const rows = parseCsv(text);
  const head = rows[0]?.map((h) => h.trim().toLowerCase());
  if (!head || !head.includes('title') || !head.includes('author')) {
    throw new Error('This does not look like a Goodreads library export (no Title and Author columns).');
  }
  const col = (name: string) => head.indexOf(name.toLowerCase());
  const at = (r: string[], name: string) => r[col(name)]?.trim() ?? '';
  const out: GoodreadsBook[] = [];
  for (const r of rows.slice(1)) {
    const { title, seriesName } = splitSeries(at(r, 'Title'));
    if (!title) continue;
    const authors = [at(r, 'Author'), ...at(r, 'Additional Authors').split(',')].map((a) => a.trim()).filter(Boolean);
    const shelf = at(r, 'Exclusive Shelf').toLowerCase();
    const shelves = at(r, 'Bookshelves').toLowerCase().split(',').map((s) => s.trim());
    let status: ImportStatus = shelf === 'read' ? 'FINISHED' : shelf === 'currently-reading' ? 'READING' : 'WANT_TO_READ';
    if (shelves.some((s) => ['dnf', 'did-not-finish', 'abandoned', 'did-not-finish-dnf'].includes(s))) status = 'DID_NOT_FINISH';
    const custom = shelves.map(shelfName).find((name): name is string => Boolean(name)) ?? null;
    const rating = toInt(at(r, 'My Rating'));
    out.push({
      goodreadsId: at(r, 'Book Id') || null,
      title,
      seriesName,
      authors,
      publisher: at(r, 'Publisher') || null,
      pageCount: toInt(at(r, 'Number of Pages')),
      firstPublishYear: toInt(at(r, 'Original Publication Year')) ?? toInt(at(r, 'Year Published')),
      status,
      shelf: custom,
      finishedAt: status === 'FINISHED' ? toIsoDate(at(r, 'Date Read')) : null,
      rating: rating && rating <= 5 ? rating : null,
      review: at(r, 'My Review').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim() || null,
    });
  }
  return out;
}
