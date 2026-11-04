import { distance } from 'fastest-levenshtein';

// Title matching for books. Unicode-aware on purpose: Bunko's readers have books in Tamil,
// Japanese, Hindi... and the core's TitleNormalizer keeps only a-z/0-9, which would turn
// those titles into empty strings.

/** Lowercase, accents off, punctuation to spaces; letters of any script kept. */
export function norm(text: string): string {
  return (text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** "Project Hail Mary: A Novel" -> "Project Hail Mary"; "Dune (Dune Chronicles #1)" -> "Dune". */
export function mainTitle(title: string): string {
  const cut = title.split(/\s*[:;—–(\[]|\s+-\s+/)[0] ?? title;
  return cut.trim() || title;
}

const ARTICLE = /^(the|a|an)\s+/;

function bare(text: string): string {
  return norm(text).replace(ARTICLE, '');
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 0 : 1 - distance(a, b) / max;
}

/**
 * How well what the reader typed names this title, 0-100. Exact or subtitle-free matches
 * score highest; every typed word appearing in the title scores well ("hail mary"); close
 * spelling scores by similarity ("projcet hail mary").
 */
export function titleScore(query: string, title: string): number {
  const q = bare(query);
  if (!q) return 0;
  const full = bare(title);
  const main = bare(mainTitle(title));
  if (q === full) return 100;
  if (q === main) return 97;
  // The title's opening words: "klara" for "Klara and the Sun", "a little life" for "A Little Life".
  if (`${main} `.startsWith(`${q} `) && q.replace(/\s/g, '').length >= 4) return 88;
  const qWords = q.split(' ');
  const mainWords = main.split(' ');
  const fullWords = full.split(' ');
  // Every word typed is in the title, and they say something ("hail mary", not "the").
  if (qWords.every((w) => fullWords.includes(w)) && q.replace(/\s/g, '').length >= 4) {
    // Coverage of the title's distinct words: "tomorrow" covers half of "Tomorrow, and Tomorrow...".
    const coverage = new Set(qWords).size / new Set(mainWords).size;
    return Math.round(70 + 20 * Math.min(1, coverage));
  }
  // Every typed word is a title word give or take a typo ("tomorow and tomorrow" for
  // "Tomorrow, and Tomorrow, and Tomorrow"), and the words cover most of what the title says.
  const fuzzyHit = (w: string) => fullWords.some((t) => t === w || (w.length >= 4 && t.length >= 4 && distance(w, t) <= 1));
  const distinctTitle = new Set(mainWords);
  const covered = [...distinctTitle].filter((t) => qWords.some((w) => w === t || (w.length >= 4 && t.length >= 4 && distance(w, t) <= 1)));
  if (qWords.every(fuzzyHit) && q.replace(/\s/g, '').length >= 4 && covered.length / distinctTitle.size >= 0.6) {
    return Math.round(72 + 13 * (covered.length / distinctTitle.size));
  }
  const best = Math.max(similarity(q, main), similarity(q, full));
  return Math.round(best * 100);
}

export interface Scored<T> {
  item: T;
  score: number;
}

export function rankByTitle<T extends { title: string }>(query: string, items: T[]): Scored<T>[] {
  return items
    .map((item) => ({ item, score: titleScore(query, item.title) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * Whether a message mentions this title: its main title appears as whole words, or a run of
 * words in the message spells it closely ("finsihed projetc hail mary"). Short titles ("It",
 * "Us") must match exactly so ordinary words don't count.
 */
export function mentions(message: string, title: string): boolean {
  const msg = ` ${norm(message)} `;
  const main = bare(mainTitle(title));
  if (!main) return false;
  if (msg.includes(` ${main} `)) return main.length >= 3 || /[^\p{Script=Latin}\s\d]/u.test(main);
  const full = bare(title);
  if (full !== main && msg.includes(` ${full} `)) return true;
  // The title's opening words as a shorthand reference ("harry potter" for
  // "Harry Potter and the Chamber of Secrets") -- the same shortcut
  // titleScore() already gives the action-planning path; without it here
  // too, a shortened reference in a *question* ("have I rated harry
  // potter?") silently fails to match and falls back to whichever book
  // the conversation happened to be about last, answering the wrong one.
  const mainWords = main.split(' ');
  for (let n = 2; n < mainWords.length; n++) {
    const opening = mainWords.slice(0, n).join(' ');
    if (opening.replace(/\s/g, '').length >= 6 && msg.includes(` ${opening} `)) return true;
  }
  const msgWords = norm(message).split(' ');
  // Any other run of the message's words that substantially covers the
  // title, reusing titleScore()'s own "every word is in the title, and
  // they say something" coverage logic -- catches a reference to the
  // title's middle/end ("the chamber of secrets book" for "Harry Potter
  // and the Chamber of Secrets"), not just its opening (R8-04). Guarded
  // to skip spans of only short/common words, which would otherwise
  // false-positive against almost any title sharing "the"/"of"/"and".
  if (mainWords.length >= 2) {
    for (let len = 2; len <= mainWords.length; len++) {
      for (let i = 0; i + len <= msgWords.length; i++) {
        const span = msgWords.slice(i, i + len);
        if (!span.some((w) => w.length >= 4)) continue;
        if (titleScore(span.join(' '), title) >= 75) return true;
      }
    }
  }
  const words = main.split(' ');
  if (main.replace(/\s/g, '').length < 6) return false;
  for (let i = 0; i + words.length <= msgWords.length; i++) {
    const window = msgWords.slice(i, i + words.length).join(' ');
    if (similarity(window.replace(ARTICLE, ''), main) >= 0.85) return true;
  }
  return false;
}

/**
 * Titles (from `titles`) the message names, longest first. A longer title's words are taken
 * out before shorter ones are looked for, so "Dune Messiah" alone doesn't also count as
 * "Dune", while "Dune Messiah ... than Dune" names both.
 */
export function namedTitles(message: string, titles: string[]): string[] {
  let rest = ` ${norm(message)} `;
  const named: string[] = [];
  for (const title of [...titles].sort((a, b) => b.length - a.length)) {
    if (!mentions(rest, title)) continue;
    named.push(title);
    for (const form of [norm(title), bare(mainTitle(title))]) {
      const at = rest.indexOf(` ${form} `);
      if (at >= 0) {
        rest = `${rest.slice(0, at)} ${rest.slice(at + form.length + 1)}`;
        break;
      }
    }
  }
  return named;
}

/** A shelf the reader named: exact, without the word "shelf", or close spelling. */
export function matchShelf<T extends { name: string }>(name: string, shelves: T[]): T | undefined {
  const q = norm(name).replace(/\b(shelf|shelves|list)\b/g, '').trim();
  if (!q) return undefined;
  const scored = shelves
    .map((shelf) => {
      const n = norm(shelf.name).replace(/\b(shelf|shelves|list)\b/g, '').trim();
      return { shelf, score: n === q ? 1 : similarity(n, q) };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best && best.score >= 0.8) return best.shelf;
  // "comfort" for "Comfort Reads": every word typed is a word (or the start of one) of exactly one shelf's name.
  const typed = q.split(' ').filter(Boolean);
  const holding = shelves.filter((shelf) => {
    const words = norm(shelf.name).replace(/\b(shelf|shelves|list)\b/g, '').trim().split(' ').filter(Boolean);
    return typed.every((t) => words.some((w) => w === t || (t.length >= 4 && w.startsWith(t))));
  });
  return holding.length === 1 ? holding[0] : undefined;
}

/** "a, b and c" */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
