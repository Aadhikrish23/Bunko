/**
 * T-176: reads CatalogueBook and writes a Markdown report: counts by language, tier and author, the most popular
 * and the underrated books, and checks on the data itself (missing fields, odd titles, duplicates).
 *
 *   npx ts-node --transpile-only scripts/catalogue/report-catalogue.ts [outFile]
 */
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../../src/config/prisma';

const OUT = process.argv[2] ?? `D:/bunko-data/reports/catalogue-report-${new Date().toISOString().slice(0, 10)}.md`;
const LANGS: Record<string, string> = {
  tam: 'Tamil', hin: 'Hindi', mal: 'Malayalam', tel: 'Telugu', kan: 'Kannada', ben: 'Bengali', mar: 'Marathi',
  guj: 'Gujarati', pan: 'Punjabi', urd: 'Urdu', san: 'Sanskrit', sin: 'Sinhala', nep: 'Nepali', eng: 'English',
};
const TIERS = ['popular', 'well-known', 'underrated', 'niche', 'unrated'];

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '0%');
const table = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

async function main() {
  const out: string[] = [`# Bunko catalogue report, ${new Date().toISOString().slice(0, 10)}\n`];
  const total = await prisma.catalogueBook.count();
  out.push(`**${total.toLocaleString()} books** in the catalogue.\n`);

  // 1. Tier overall
  const tiers = await prisma.catalogueBook.groupBy({ by: ['tier'], _count: true });
  out.push('## Popularity tiers (all books)\n');
  out.push('popular = 1,000+ readers shelved it; well-known = 200-999; underrated = rated 4.0+ by 5+ readers but under 200 readers; niche = some readers or ratings; unrated = none.\n');
  out.push(table(['Tier', 'Books', 'Share'], TIERS.map((t) => [t, (tiers.find((x) => x.tier === t)?._count ?? 0).toLocaleString(), pct(tiers.find((x) => x.tier === t)?._count ?? 0, total)])));

  // 2. Per language: books with an edition in that language, by tier
  out.push('\n## By language (books that have an edition in the language)\n');
  const langRows: (string | number)[][] = [];
  for (const [code, name] of Object.entries(LANGS)) {
    const n = await prisma.catalogueBook.count({ where: { languages: { has: code } } });
    const byTier = await Promise.all(TIERS.map((t) => prisma.catalogueBook.count({ where: { languages: { has: code }, tier: t } })));
    langRows.push([name, n.toLocaleString(), ...byTier.map((x) => x.toLocaleString())]);
  }
  out.push(table(['Language', 'Books', ...TIERS], langRows));

  // 3. Tamil deep dive
  const tamil = { languages: { has: 'tam' } };
  const tamilTotal = await prisma.catalogueBook.count({ where: tamil });
  out.push(`\n## Tamil (${tamilTotal.toLocaleString()} books)\n`);
  const scripts = await prisma.catalogueBook.groupBy({ by: ['titleScript'], where: tamil, _count: true });
  out.push('Script of the title: ' + scripts.map((s) => `${s.titleScript ?? 'unknown'} ${s._count.toLocaleString()} (${pct(s._count, tamilTotal)})`).join(', ') + '\n');
  out.push('tamil = title in Tamil letters; romanized = Tamil written in Latin letters with accents (how Open Library writes most Tamil titles); latin = a plain English-style title with a Tamil edition, mostly a translated world book; other = another script.\n');
  const show = (rows: { title: string; authors: string[]; firstPublishYear: number | null; readers: number; ratingAvg: number | null; ratingsCount: number }[]) =>
    table(['Title', 'Author', 'Year', 'Readers', 'Rating'], rows.map((b) => [b.title.replace(/\|/g, '/'), b.authors[0] ?? '', b.firstPublishYear ?? '', b.readers, b.ratingAvg ? `${b.ratingAvg} (${b.ratingsCount})` : '']));
  const sel = { title: true, authors: true, firstPublishYear: true, readers: true, ratingAvg: true, ratingsCount: true } as const;
  out.push('### Most popular Tamil books (Tamil or romanized title)\n');
  out.push(show(await prisma.catalogueBook.findMany({ where: { ...tamil, titleScript: { in: ['tamil', 'romanized'] } }, orderBy: { readers: 'desc' }, take: 25, select: sel })));
  out.push('\n### Most popular world books with a Tamil edition\n');
  out.push(show(await prisma.catalogueBook.findMany({ where: { ...tamil, titleScript: 'latin' }, orderBy: { readers: 'desc' }, take: 25, select: sel })));
  out.push('\n### Underrated Tamil books (best rated first)\n');
  out.push(show(await prisma.catalogueBook.findMany({ where: { ...tamil, tier: 'underrated' }, orderBy: [{ ratingAvg: 'desc' }, { ratingsCount: 'desc' }], take: 25, select: sel })));

  // 4. Authors
  out.push('\n## Authors with the most books (Tamil editions)\n');
  const authors = await prisma.$queryRaw<{ author: string; books: bigint; readers: bigint }[]>`
    SELECT "authors"[1] AS author, COUNT(*) AS books, COALESCE(SUM("readers"),0) AS readers
    FROM "CatalogueBook" WHERE 'tam' = ANY("languages") GROUP BY 1 ORDER BY books DESC LIMIT 25`;
  out.push(table(['Author', 'Books', 'Total readers'], authors.map((a) => [a.author, Number(a.books), Number(a.readers)])));
  out.push('\n## Authors with the most readers (all books)\n');
  const topAuthors = await prisma.$queryRaw<{ author: string; books: bigint; readers: bigint }[]>`
    SELECT "authors"[1] AS author, COUNT(*) AS books, COALESCE(SUM("readers"),0) AS readers
    FROM "CatalogueBook" GROUP BY 1 ORDER BY readers DESC LIMIT 25`;
  out.push(table(['Author', 'Books', 'Total readers'], topAuthors.map((a) => [a.author, Number(a.books), Number(a.readers)])));

  // 5. Is the data right? checks
  out.push('\n## Data checks (is everything coming through properly?)\n');
  const c = async (sql: Promise<{ n: bigint }[]>) => Number((await sql)[0]?.n ?? 0);
  const checks: [string, number][] = [
    ['No publication year', await prisma.catalogueBook.count({ where: { firstPublishYear: null } })],
    ['No cover', await prisma.catalogueBook.count({ where: { coverImageUrl: null } })],
    ['No subjects (genres)', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE cardinality("genres")=0`)],
    ['No page count', await prisma.catalogueBook.count({ where: { pageCount: null } })],
    ['No publisher', await prisma.catalogueBook.count({ where: { publisher: null } })],
    ['Title holds a slash (bilingual or transliterated title)', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE title LIKE '%/%'`)],
    ['Title is shorter than 3 characters', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE char_length(title) < 3`)],
    ['Title is all capitals', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE title = upper(title) AND title ~ '[A-Z]{4}'`)],
    ['Year before 1450 or after this year', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE "firstPublishYear" < 1450 OR "firstPublishYear" > extract(year from now())`)],
    ['Author name is a placeholder (unknown, anonymous, various)', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM "CatalogueBook" WHERE lower("authors"[1]) ~ '^(unknown|anonymous|various|n/a)'`)],
    ['Same title by more than one author (possible duplicates or namesakes)', await c(prisma.$queryRaw`SELECT COUNT(*) n FROM (SELECT "titleKey" FROM "CatalogueBook" GROUP BY 1 HAVING COUNT(*) > 1) x`)],
  ];
  out.push(table(['Check', 'Books', 'Share'], checks.map(([k, n]) => [k, n.toLocaleString(), pct(n, total)])));
  out.push('\nAn "unrated" or "no year" book is not wrong, only thin: Open Library holds little about many Tamil titles.\n');

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, out.join('\n') + '\n');
  console.log(`wrote ${OUT}`);
  await prisma.$disconnect();
}
void main();
