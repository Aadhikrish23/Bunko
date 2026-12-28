// Reads "My Clippings.txt", the file a Kindle e-reader keeps on the device. Amazon has no public API for a reader's
// highlights, so the reader's own file is the only door in (nothing is fetched from Amazon).
//
//   The Left Hand of Darkness (Ursula K. Le Guin)
//   - Your Highlight on page 12 | Location 183-185 | Added on Sunday, 1 January 2023 10:00:00
//
//   Highlighted text...
//   ==========

export interface KindleClipping {
  title: string;
  author: string | null;
  kind: 'highlight' | 'note';
  location: string | null; // "183-185" or "page 12"
  text: string;
  addedAt: string | null; // as written in the file
}

export interface KindleBook {
  title: string;
  author: string | null;
  clippings: KindleClipping[];
}

// "Title (Author)": the last parenthesis is the author, unless the line has none.
export function splitTitleLine(line: string): { title: string; author: string | null } {
  const clean = line.replace(/^\uFEFF/, '').trim();
  const m = /^(.*\S)\s+\(([^()]+)\)\s*$/.exec(clean);
  if (!m) return { title: clean, author: null };
  const author = m[2]!.trim();
  // "(Book 2)" or "(Penguin Classics)" is not an author; an author is written as a name or "Last, First".
  if (/\d/.test(author) || /\b(?:book|vol|volume|edition|series|classics|illustrated)\b/i.test(author)) return { title: clean, author: null };
  return { title: m[1]!.trim(), author: author.includes(';') ? author.split(';')[0]!.trim() : author };
}

export function parseClippings(text: string): KindleClipping[] {
  const out: KindleClipping[] = [];
  for (const block of text.replace(/\r\n/g, '\n').split(/\n={5,}\n?/)) {
    const lines = block.split('\n');
    while (lines.length && lines[0]!.trim() === '') lines.shift();
    if (lines.length < 2) continue;
    const { title, author } = splitTitleLine(lines[0]!);
    const meta = lines[1]!;
    const kind = /\bhighlight\b/i.test(meta) ? 'highlight' : /\bnote\b/i.test(meta) ? 'note' : null;
    if (!kind || !title) continue; // bookmarks have nothing to keep
    const body = lines.slice(2).join('\n').trim();
    if (!body || /you have reached the clipping limit/i.test(body)) continue;
    const loc = /Location\s+([\d-]+)/i.exec(meta)?.[1] ?? null;
    const page = /\bpage\s+(\d+)/i.exec(meta)?.[1] ?? null;
    out.push({
      title,
      author,
      kind,
      location: loc ?? (page ? `page ${page}` : null),
      text: body,
      addedAt: /Added on\s+(.+)$/i.exec(meta)?.[1]?.trim() ?? null,
    });
  }
  return out;
}

// One entry per book; a note is kept with the highlight it was written on (same location).
export function groupByBook(clippings: KindleClipping[]): KindleBook[] {
  const books = new Map<string, KindleBook>();
  for (const c of clippings) {
    const key = `${c.title.toLowerCase()}|${(c.author ?? '').toLowerCase()}`;
    let book = books.get(key);
    if (!book) {
      book = { title: c.title, author: c.author, clippings: [] };
      books.set(key, book);
    }
    book.clippings.push(c);
  }
  for (const book of books.values()) {
    const merged: KindleClipping[] = [];
    for (const c of book.clippings) {
      const host = c.kind === 'note' ? [...merged].reverse().find((m) => m.kind === 'highlight' && sameSpot(m.location, c.location)) : undefined;
      if (host) host.text = `${host.text}\n\nMy note: ${c.text}`;
      else merged.push({ ...c });
    }
    // The same passage highlighted twice (Kindle repeats an edited highlight) is kept once.
    const seen = new Set<string>();
    book.clippings = merged.filter((c) => (seen.has(c.text) ? false : (seen.add(c.text), true)));
  }
  return [...books.values()];
}

// A note at "184" sits on the highlight "183-185".
function sameSpot(highlight: string | null, note: string | null): boolean {
  if (!highlight || !note) return false;
  const [a, b] = highlight.split('-').map((n) => Number(n));
  const [n] = note.split('-').map((x) => Number(x));
  if (!Number.isFinite(a) || !Number.isFinite(n)) return highlight === note;
  return n! >= a! && n! <= (Number.isFinite(b) ? b! : a!);
}
