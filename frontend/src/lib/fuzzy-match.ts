// A forgiving "does this book match what was typed" for search boxes: every typed word has to
// appear in the title or author, give or take a typo ("piranesy" finds Piranesi).

function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Edit distance, giving up (returning max + 1) once it can't come in under `max`. */
function distanceWithin(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length]!;
}

/** One typed word against one word of the text: contained in it, or a near spelling of it. */
function wordMatches(typed: string, word: string): boolean {
  if (word.includes(typed)) return true;
  if (typed.length < 5) return false;
  const allowed = typed.length >= 8 ? 2 : 1;
  return distanceWithin(typed, word, allowed) <= allowed || distanceWithin(typed, word.slice(0, typed.length), allowed) <= allowed;
}

/** Whether every word typed is found (allowing a typo) in the given text fields. */
export function fuzzyMatches(query: string, ...fields: string[]): boolean {
  const typed = normalize(query).split(' ').filter(Boolean);
  if (typed.length === 0) return false;
  const words = fields.flatMap((field) => normalize(field).split(' ')).filter(Boolean);
  return typed.every((t) => words.some((w) => wordMatches(t, w)));
}
