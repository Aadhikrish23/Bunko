/**
 * T-176: pulls book records from Open Library's search API (its data is public domain) into JSON lines on disk,
 * one file per language, so the import can be run, stopped and repeated. Resumable: a state file remembers the next
 * offset of every job. Polite: one request at a time with a pause, an identifying User-Agent, backing off on errors.
 *
 *   npx ts-node --transpile-only scripts/catalogue/harvest-open-library.ts [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] ?? 'D:/bunko-data/openlibrary/harvest';
const UA = 'Bunko/1.0 (personal book journal; bulk catalogue build; contact via github.com/Aadhikrish23/Bunko)';
const FIELDS = [
  'key', 'title', 'author_name', 'author_key', 'first_publish_year', 'language', 'ratings_average', 'ratings_count',
  'readinglog_count', 'want_to_read_count', 'currently_reading_count', 'already_read_count', 'edition_count',
  'subject', 'isbn', 'number_of_pages_median', 'publisher', 'cover_i',
].join(',');
const PAGE = 100;
const PAUSE_MS = 1200;

interface Job { lang: string; max: number; query?: string; id?: string }
// Tamil in full; every other Indian language to its 15,000 most-shelved works; English and the big world languages
// by readers (a bare "all of English" is too heavy for the search to sort).
const INDIC = ['hin', 'mal', 'tel', 'kan', 'ben', 'mar', 'guj', 'pan', 'urd', 'san', 'sin', 'nep'];
const WORLD = ['spa', 'fre', 'ger', 'jpn', 'chi', 'rus', 'ara', 'por', 'ita', 'kor'];
const JOBS: Job[] = [
  { lang: 'tam', max: Infinity },
  ...INDIC.map((lang) => ({ lang, max: 15000 })),
  { lang: 'eng', max: 21000, query: 'language:eng AND readinglog_count:[50 TO *]' },
  { lang: 'eng', id: 'eng-mid', max: 30000, query: 'language:eng AND readinglog_count:[8 TO 49]' },
  ...WORLD.map((lang) => ({ lang, max: 5000, query: `language:${lang} AND readinglog_count:[3 TO *]` })),
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const statePath = path.join(OUT, 'state.json');
const state: Record<string, number> = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};

async function page(lang: string, offset: number, query?: string): Promise<{ docs: unknown[]; numFound: number }> {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query ?? `language:${lang}`)}&sort=readinglog&limit=${PAGE}&offset=${offset}&fields=${FIELDS}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
      if (res.ok) return (await res.json()) as { docs: unknown[]; numFound: number };
      if (attempt >= 8) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (attempt >= 8) throw err;
    }
    await sleep(Math.min(120_000, 5_000 * attempt * attempt));
  }
}

async function main() {
  for (const job of JOBS) {
    const id = job.id ?? job.lang;
    const file = path.join(OUT, `${id}.jsonl`);
    let offset = state[id] ?? 0;
    for (;;) {
      if (offset >= job.max) break;
      let got: { docs: unknown[]; numFound: number } | null = null;
      // A network outage can outlast the retries inside page(): wait it out (up to about an hour) instead of stopping.
      for (let outage = 0; outage < 12 && !got; outage++) {
        try {
          got = await page(job.lang, offset, job.query);
        } catch (err) {
          console.log(`${id}: ${String(err).slice(0, 80)}; waiting 5 minutes`);
          await sleep(300_000);
        }
      }
      if (!got) throw new Error('Open Library stayed unreachable');
      const { docs, numFound } = got;
      if (docs.length === 0) break;
      fs.appendFileSync(file, docs.map((d) => JSON.stringify(d)).join('\n') + '\n');
      offset += docs.length;
      state[id] = offset;
      fs.writeFileSync(statePath, JSON.stringify(state));
      if (offset % 1000 < PAGE) console.log(`${id}: ${offset} of ${Math.min(numFound, job.max)}`);
      if (offset >= numFound) break;
      await sleep(PAUSE_MS);
    }
    console.log(`${id}: done (${state[id]})`);
  }
}
void main();
