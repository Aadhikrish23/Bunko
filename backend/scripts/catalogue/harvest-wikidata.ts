/**
 * T-177: Tamil books from Wikidata (CC0), with titles in Tamil letters. Writes JSON lines next to the Open Library
 * harvest; import-open-library.ts picks them up. Literary works with an author (books, novels, poetry collections...) whose
 * language or original language is Tamil.
 *
 *   npx ts-node --transpile-only scripts/catalogue/harvest-wikidata.ts [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] ?? 'D:/bunko-data/openlibrary/harvest';
const UA = 'Bunko/1.0 (personal book journal; contact via github.com/Aadhikrish23/Bunko)';
const PAGE = 2000;

const query = (offset: number) => `
SELECT ?item ?ta ?en ?authorTa ?authorEn ?isbn13 ?isbn10 ?year WHERE {
  { SELECT DISTINCT ?item WHERE {
      ?item wdt:P31/wdt:P279* wd:Q7725634. FILTER EXISTS { ?item wdt:P50 ?anyAuthor }
      { ?item wdt:P407 wd:Q5885 } UNION { ?item wdt:P364 wd:Q5885 }
    } ORDER BY ?item LIMIT ${PAGE} OFFSET ${offset} }
  OPTIONAL { ?item rdfs:label ?ta FILTER(LANG(?ta) = "ta") }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wdt:P50 ?a. OPTIONAL { ?a rdfs:label ?authorTa FILTER(LANG(?authorTa) = "ta") } OPTIONAL { ?a rdfs:label ?authorEn FILTER(LANG(?authorEn) = "en") } }
  OPTIONAL { ?item wdt:P212 ?isbn13 }
  OPTIONAL { ?item wdt:P957 ?isbn10 }
  OPTIONAL { ?item wdt:P577 ?d. BIND(YEAR(?d) AS ?year) }
}`;

type Binding = Record<string, { value: string } | undefined>;

async function run(offset: number): Promise<Binding[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ query: query(offset) }),
        signal: AbortSignal.timeout(120_000),
      });
      if (res.ok) return ((await res.json()) as { results: { bindings: Binding[] } }).results.bindings;
      if (attempt >= 6) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (attempt >= 6) throw err;
    }
    await new Promise((r) => setTimeout(r, 10_000 * attempt));
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'wikidata.jsonl');
  fs.writeFileSync(file, '');
  const books = new Map<string, Record<string, unknown>>();
  for (let offset = 0; ; offset += PAGE) {
    const rows = await run(offset);
    if (rows.length === 0) break;
    for (const r of rows) {
      const qid = r.item?.value.split('/').pop() ?? '';
      if (!qid) continue;
      const cur = books.get(qid) ?? { qid, ta: r.ta?.value, en: r.en?.value, authors: [] as string[], year: r.year ? Number(r.year.value) : null, isbn: null };
      const author = r.authorTa?.value ?? r.authorEn?.value;
      if (author && !(cur.authors as string[]).includes(author)) (cur.authors as string[]).push(author);
      if (!cur.isbn) cur.isbn = r.isbn13?.value ?? r.isbn10?.value ?? null;
      books.set(qid, cur);
    }
    console.log(`wikidata: ${offset + rows.length} rows, ${books.size} books`);
    if (rows.length < PAGE) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  fs.writeFileSync(file, [...books.values()].map((b) => JSON.stringify(b)).join('\n') + '\n');
  console.log(`wikidata: done, ${books.size} books`);
}
void main();
