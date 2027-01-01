/**
 * T-176/T-177: loads the JSON lines written by harvest-open-library.ts and harvest-wikidata.ts into CatalogueBook,
 * cleaning every record on the way: titles and authors tidied, junk and placeholder authors dropped, years checked,
 * duplicates merged, one display name per author. Replaces the rows an earlier run loaded (open-library, wikidata);
 * rows found by web search or added by readers are left alone. Writes a log of what it changed.
 *
 *   npx ts-node --transpile-only scripts/catalogue/import-open-library.ts [harvestDir] [logFile]
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { prisma } from '../../src/config/prisma';
import { accentCount, authorSoundKey, catalogueKey, cleanAuthor, cleanTitle, qualityScore, saneYear, textSound } from '../../src/modules/metadata/catalogue-clean';

const DIR = process.argv[2] ?? 'D:/bunko-data/openlibrary/harvest';
const LOG = process.argv[3] ?? `D:/bunko-data/reports/cleanup-log-${new Date().toISOString().slice(0, 10)}.md`;

interface Doc {
  key?: string; title?: string; author_name?: string[]; first_publish_year?: number; language?: string[];
  ratings_average?: number; ratings_count?: number; readinglog_count?: number; want_to_read_count?: number;
  edition_count?: number; subject?: string[]; isbn?: string[]; number_of_pages_median?: number; publisher?: string[]; cover_i?: number;
  // Wikidata lines
  qid?: string; ta?: string; en?: string; authors?: string[]; year?: number | null;
}

/** tamil = Tamil letters; romanized = Latin letters with accents (Open Library's way of writing Tamil); latin = plain; other = another script. */
export function titleScript(title: string): 'tamil' | 'romanized' | 'latin' | 'other' {
  if (/[\u0B80-\u0BFF]/.test(title)) return 'tamil';
  if (/[^\u0000-\u036F\u1E00-\u1EFF\s\p{P}\p{S}\p{N}]/u.test(title)) return 'other';
  return /[\u0080-\u036F\u1E00-\u1EFF]/.test(title) ? 'romanized' : 'latin';
}

export function tierOf(readers: number, ratingsCount: number, ratingAvg: number | null): string {
  if (readers >= 1000) return 'popular';
  if (readers >= 200) return 'well-known';
  if (ratingsCount >= 5 && (ratingAvg ?? 0) >= 4.0) return 'underrated';
  if (readers > 0 || ratingsCount > 0) return 'niche';
  return 'unrated';
}

const stats = { lines: 0, badTitle: 0, noWork: 0, placeholderAuthor: 0, badYear: 0, merged: 0, authorMerges: new Map<string, Set<string>>() };

type Row = NonNullable<ReturnType<typeof rowOf>>;

function isbnOf(list: string[] | undefined): string | null {
  return (list ?? []).map((i) => i.replace(/[^0-9X]/gi, '')).find((i) => i.length === 13) ?? null;
}

function rowOf(d: Doc) {
  const wikidata = Boolean(d.qid);
  const rawTitle = wikidata ? (d.ta && d.en && d.ta !== d.en ? `${d.ta} / ${d.en}` : (d.ta ?? d.en ?? '')) : (d.title ?? '');
  const title = cleanTitle(rawTitle);
  if (!title) { stats.badTitle++; return null; }
  const sourceId = wikidata ? d.qid! : (d.key ?? '').replace('/works/', '');
  if (!(wikidata ? /^Q\d+$/ : /^OL\d+[WM]$/).test(sourceId)) { stats.noWork++; return null; }
  const rawAuthors = (wikidata ? d.authors : d.author_name) ?? [];
  const authors = [...new Set(rawAuthors.map(cleanAuthor).filter((a): a is string => !!a))].slice(0, 4);
  if (rawAuthors.length > 0 && authors.length === 0) stats.placeholderAuthor++;
  const rawYear = wikidata ? d.year : d.first_publish_year;
  const firstPublishYear = saneYear(rawYear);
  if (rawYear && !firstPublishYear) stats.badYear++;
  const readers = d.readinglog_count ?? 0;
  const ratingsCount = d.ratings_count ?? 0;
  const ratingAvg = typeof d.ratings_average === 'number' ? Math.round(d.ratings_average * 100) / 100 : null;
  const isbn = wikidata ? ((d as { isbn?: string | null }).isbn ?? null) : isbnOf(d.isbn);
  const coverImageUrl = d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null;
  const genres = (d.subject ?? []).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 40).slice(0, 8);
  const row = {
    titleKey: catalogueKey(title),
    titleSound: textSound(title),
    authorSound: null as string | null,
    authorKey: authors[0] ? catalogueKey(authors[0]) : 'unknown',
    workKey: wikidata ? null : sourceId,
    title, authors,
    isbn,
    language: null as string | null,
    languages: wikidata ? ['tam'] : (d.language ?? []).slice(0, 40),
    titleScript: titleScript(title),
    firstPublishYear,
    pageCount: d.number_of_pages_median && d.number_of_pages_median > 0 && d.number_of_pages_median < 20000 ? d.number_of_pages_median : null,
    publisher: d.publisher?.[0]?.trim().slice(0, 120) || null,
    description: null as string | null,
    coverImageUrl,
    genres,
    source: wikidata ? 'wikidata' : 'open-library', sourceId, confirmed: true,
    ratingAvg, ratingsCount, readers, wantToRead: d.want_to_read_count ?? 0, editionCount: d.edition_count ?? 0,
    tier: tierOf(readers, ratingsCount, ratingAvg),
    quality: 0,
  };
  row.quality = qualityScore({ ...row });
  return row.titleKey ? row : null;
}

async function main() {
  const rows: Row[] = [];
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.jsonl'))) {
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(DIR, f)), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      stats.lines++;
      try {
        const row = rowOf(JSON.parse(line) as Doc);
        if (row) rows.push(row);
      } catch { /* a broken line is skipped */ }
    }
  }

  // One display name per person: spellings that sound alike share the name most of their books use.
  const nameCount = new Map<string, number>();
  for (const r of rows) for (const a of r.authors) nameCount.set(a, (nameCount.get(a) ?? 0) + 1);
  const groups = new Map<string, Map<string, number>>();
  for (const [name, n] of nameCount) {
    const key = authorSoundKey(name);
    if (key.length < 5) continue;
    const g = groups.get(key) ?? new Map<string, number>();
    g.set(name, n);
    groups.set(key, g);
  }
  const display = new Map<string, string>();
  for (const g of groups.values()) {
    if (g.size < 2) continue;
    const best = [...g.entries()].sort((a, b) => accentCount(a[0]) - accentCount(b[0]) || b[1] - a[1] || a[0].length - b[0].length)[0]![0];
    for (const name of g.keys()) if (name !== best) { display.set(name, best); (stats.authorMerges.get(best) ?? stats.authorMerges.set(best, new Set()).get(best)!).add(name); }
  }
  for (const r of rows) {
    if (r.authors.length > 0) {
      r.authors = [...new Set(r.authors.map((a) => display.get(a) ?? a))];
      r.authorKey = catalogueKey(r.authors[0]!);
      r.authorSound = textSound(r.authors[0]!);
    }
  }

  // Duplicates (same title and first author): the fuller record wins and takes what the other adds.
  const byKey = new Map<string, Row>();
  for (const r of rows) {
    const k = `${r.titleKey}|${r.authorKey}`;
    const have = byKey.get(k);
    if (!have) { byKey.set(k, r); continue; }
    stats.merged++;
    const [win, lose] = r.quality + r.readers / 1000 > have.quality + have.readers / 1000 ? [r, have] : [have, r];
    win.isbn ??= lose.isbn; win.coverImageUrl ??= lose.coverImageUrl; win.firstPublishYear ??= lose.firstPublishYear;
    win.pageCount ??= lose.pageCount; win.publisher ??= lose.publisher;
    if (win.genres.length === 0) win.genres = lose.genres;
    win.languages = [...new Set([...win.languages, ...lose.languages])];
    win.readers = Math.max(win.readers, lose.readers); win.wantToRead = Math.max(win.wantToRead, lose.wantToRead);
    win.ratingsCount = Math.max(win.ratingsCount, lose.ratingsCount);
    win.ratingAvg ??= lose.ratingAvg; win.editionCount += lose.editionCount;
    win.tier = tierOf(win.readers, win.ratingsCount, win.ratingAvg); win.quality = qualityScore({ ...win });
    byKey.set(k, win);
  }
  const final = [...byKey.values()];

  const del = await prisma.catalogueBook.deleteMany({ where: { source: { in: ['open-library', 'wikidata'] } } });
  const taken = new Set((await prisma.catalogueBook.findMany({ select: { titleKey: true, authorKey: true } })).map((r) => `${r.titleKey}|${r.authorKey}`));
  const fresh = final.filter((r) => !taken.has(`${r.titleKey}|${r.authorKey}`));
  let added = 0;
  for (let i = 0; i < fresh.length; i += 1000) {
    added += (await prisma.catalogueBook.createMany({ data: fresh.slice(i, i + 1000), skipDuplicates: true })).count;
  }

  const lines = [
    `# Catalogue cleanup, ${new Date().toISOString().slice(0, 10)}`, '',
    `- Lines read: ${stats.lines.toLocaleString()}; books kept after cleaning: ${final.length.toLocaleString()}; replaced ${del.count.toLocaleString()} earlier rows; added ${added.toLocaleString()}`,
    `- Dropped: ${stats.badTitle.toLocaleString()} with no usable title (empty, only symbols or digits, "untitled"); ${stats.noWork.toLocaleString()} without a valid source id`,
    `- Author field cleared (placeholder such as Unknown/Anonymous/[name missing], phone number, link): ${stats.placeholderAuthor.toLocaleString()} books; kept, with no author`,
    `- Year removed (before 1450 or in the future): ${stats.badYear.toLocaleString()}`,
    `- Duplicates merged (same title and author): ${stats.merged.toLocaleString()}`,
    `- Author spellings unified: ${[...stats.authorMerges.values()].reduce((n, s) => n + s.size, 0).toLocaleString()} variants into ${stats.authorMerges.size.toLocaleString()} names`, '',
    '## Author name merges (check these)', '',
    ...[...stats.authorMerges.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 150).map(([best, v]) => `- ${best} <- ${[...v].join('; ')}`),
  ];
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.writeFileSync(LOG, lines.join('\n') + '\n');
  console.log(lines.slice(2, 9).join('\n'));
  await prisma.$disconnect();
}
void main();
