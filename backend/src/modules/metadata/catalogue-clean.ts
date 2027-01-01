/**
 * Cleaning rules for the local catalogue (T-177). Pure functions, no imports from the search stack, so the bulk
 * scripts and the live save use exactly the same rules. A record that fails them is not stored: none of the half-baked.
 */

/** Letters and digits only, accents and case folded away (same folding as the search's titleKey). */
export function catalogueKey(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const PLACEHOLDER_AUTHOR = /^(unknown|anonymous|anon\.?|various|n\/?a|none|\[?name missing\]?|no author|unknown author|author unknown|multiple authors?|editors?)\.?$/i;
const HONORIFIC = /^(dr|mr|mrs|ms|prof|sri|shri|thiru|tmt|selvi|pr|rev|sir)\.?\s+/i;

/** Contact details and links have no place in a book's title or author. */
function stripContact(text: string): string {
  return text
    .replace(/\b(ph|phone|mob|mobile|tel|cell|call)\b\.?\s*:?\s*\+?[\d\s\-()]{6,}/gi, ' ')
    .replace(/\+?\d[\d\s\-()]{8,}\d/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/gi, ' ');
}

function titleCaseIfShouting(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, '');
  // Only Latin text can shout in capitals; Tamil and other scripts have no case.
  if (letters.length < 4 || letters !== letters.toUpperCase() || letters === letters.toLowerCase()) return text;
  const small = new Set(['a', 'an', 'the', 'of', 'and', 'in', 'on', 'to', 'for', 'at', 'by', 'or']);
  return text
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function cleanTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let t = stripContact(raw.normalize('NFC'))
    .replace(/\s*=:?\s*/g, ' / ') // "Tamil mutarpustakam =: Tamil first book"
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'`“”‘’.,;:\-–—/\\[\]()]+|[\s"'`“”‘’,;:\-–—/\\[]+$/g, '')
    .replace(/\s+\/\s*$/, '')
    .replace(/\s*\/\s*/g, ' / ')
    .trim();
  // "Chivaraku Migiledi (novel)": a label copied from an encyclopaedia page, not part of the title.
  t = t.replace(/\s*\((?:[\p{L}-]+\s+)?(?:novel|book|novella|short story|short stories|play|poem|film|series|collection|author)\)\s*$/iu, '');
  t = titleCaseIfShouting(t);
  if (t.length < 2 || t.length > 300) return null;
  if (!/\p{L}/u.test(t)) return null; // only digits or symbols
  if (/^(untitled|unknown|no title|title missing|n\/a)$/i.test(t)) return null;
  return t;
}

/** The author as a reader would write the name, or null when the field holds no person. */
export function cleanAuthor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let a = stripContact(raw.normalize('NFC'));
  // Catalogue scanning leaves marks behind: "Bhide.*", "Sādhū.· Singha", "Bhart?rhari", "[Sen", "Jeyamo:kan".
  a = a
    .replace(/(\p{L}{2,})\.\s*[·*]+/gu, '$1')
    .replace(/\s*[·*]+\s*/g, ' ')
    .replace(/[?[\]~]/g, '')
    .replace(/(?<=\p{L}):(?=\p{L})/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  a = a.replace(/\s*\((?:author|writer|editor|illustrator|translator|narrator)s?\)\s*/gi, ' ');
  a = a.replace(/\s*\([^)]*\d{3,4}[^)]*\)\s*/g, ' ').replace(/,?\s*\d{4}\s*-\s*(\d{4})?\s*$/, '').trim();
  a = a.replace(/[\s,;:]+$/g, '').replace(/\.$/, '').trim();
  // "Tolstoy, Leo" -> "Leo Tolstoy" (one comma, both sides short words)
  const m = a.match(/^([^,]{2,40}),\s*([^,]{1,40})$/);
  if (m && !/\b(jr|sr|ii|iii)\b/i.test(m[2]!) && m[2]!.split(' ').length <= 3) a = `${m[2]} ${m[1]}`.replace(/\s+/g, ' ').trim();
  a = a.replace(HONORIFIC, '').trim();
  // "Kazuo Ishiguro Ishiguro": a word repeated by a careless import.
  a = a.replace(/(^|\s)(\p{L}{3,})\s+\2(?=\s|$)/giu, '$1$2');
  // "KAZUO. ISHIGURO": a name in capitals is written as a name.
  if (/\p{Lu}/u.test(a) && a === a.toUpperCase() && a !== a.toLowerCase()) a = titleCaseIfShouting(a.replace(/(\p{L}{3,})\./gu, '$1'));
  if (a.length < 2 || a.length > 120) return null;
  if (PLACEHOLDER_AUTHOR.test(a) || /\d{3,}/.test(a) || !/\p{L}/u.test(a)) return null;
  return a;
}

/** One word as it sounds, so "Vishnupuram" and "Viṣṇupuram", "Sujatha" and "Cujātā" meet. */
export function wordSound(word: string): string {
  return word
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/sh/g, 's')
    .replace(/(th|dh|bh|kh|gh|ph)/g, (m) => m[0]!)
    .replace(/c(?!h)/g, 's')
    .replace(/w/g, 'v')
    .replace(/z/g, 'l')
    .replace(/(.)\1+/g, '$1');
}

/** The words of a title or name as sounds, for a search that ignores the spelling scheme. */
export function soundWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(wordSound)
    .filter(Boolean);
}

/** The whole text as one string of sounds, stored next to the title and author for substring search. */
export function textSound(text: string): string {
  return soundWords(text).join('');
}

/**
 * A key under which spellings of one person's name meet ("Cujātā" and "Sujatha"; "Mulk-Raj" and "Mulkraj"). Used to
 * choose one display name per person; never to make books disappear. A one-letter initial is kept as it is, so
 * "C. Radhakrishnan" and "S. Radhakrishnan" stay two people.
 */
export function authorSoundKey(name: string): string {
  const tokens = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const body = tokens.map((token) => (token.length === 1 ? token : wordSound(token))).join('');
  // With an initial in the name, "A. Mani" must not meet the one-word "Ammani": the word count has to match too.
  return tokens.some((token) => token.length === 1) ? `${tokens.length}:${body}` : body;
}

/** How readable a spelling is for someone typing on a plain keyboard: fewer accented letters is better. */
export function accentCount(name: string): number {
  return (name.normalize('NFD').match(/\p{M}/gu) ?? []).length + (name.match(/[^\u0000-\u007F]/g) ?? []).length;
}

export interface QualityInput {
  firstPublishYear?: number | null; pageCount?: number | null; publisher?: string | null; description?: string | null;
  coverImageUrl?: string | null; genres?: string[]; isbn?: string | null; authors: string[];
}

/** 0-100: how much a record tells the reader. Used to choose between duplicates and to order equal matches. */
export function qualityScore(b: QualityInput): number {
  return (
    (b.authors.length > 0 ? 25 : 0) +
    (b.firstPublishYear ? 15 : 0) +
    (b.isbn ? 15 : 0) +
    (b.coverImageUrl ? 15 : 0) +
    ((b.genres?.length ?? 0) > 0 ? 10 : 0) +
    (b.description ? 10 : 0) +
    (b.pageCount ? 5 : 0) +
    (b.publisher ? 5 : 0)
  );
}

export function saneYear(year: number | null | undefined): number | null {
  return year && year >= 1450 && year <= new Date().getFullYear() + 1 ? year : null;
}
