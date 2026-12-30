// Small pure helpers for the catalogue search: language codes, ISBN forms and a rough Latin -> Tamil spelling.

/** The codes the UI uses for a language, as Open Library's `language=` wants them (ISO 639-2/B: "ta" finds nothing, "tam" does). */
const OPEN_LIBRARY_LANGUAGE: Record<string, string> = {
  en: 'eng',
  ta: 'tam',
  hi: 'hin',
  ja: 'jpn',
  es: 'spa',
  fr: 'fre',
  de: 'ger',
  te: 'tel',
  ml: 'mal',
  kn: 'kan',
  bn: 'ben',
  ur: 'urd',
  ar: 'ara',
  ru: 'rus',
  zh: 'chi',
  it: 'ita',
  pt: 'por',
  ko: 'kor',
};

export function toOpenLibraryLanguage(code: string): string {
  const key = code.trim().toLowerCase();
  return OPEN_LIBRARY_LANGUAGE[key] ?? key;
}

/** Strips spaces and hyphens; returns the 10 or 13 characters of an ISBN, or null when the text is not one. */
export function cleanIsbn(text: string): string | null {
  const digits = text.replace(/[\s-]/g, '');
  return /^(?:97[89]\d{10}|\d{9}[\dXx])$/.test(digits) ? digits.toUpperCase() : null;
}

function isbn13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

function isbn10CheckDigit(first9: string): string {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return check === 10 ? 'X' : String(check);
}

/** Both forms of an ISBN (10 and 13, where the book has both): catalogues index one or the other. */
export function isbnForms(isbn: string): string[] {
  const clean = cleanIsbn(isbn);
  if (!clean) return [];
  if (clean.length === 13) {
    const forms = [clean];
    if (clean.startsWith('978')) {
      const nine = clean.slice(3, 12);
      forms.push(nine + isbn10CheckDigit(nine));
    }
    return forms;
  }
  const twelve = `978${clean.slice(0, 9)}`;
  return [twelve + isbn13CheckDigit(twelve), clean];
}

// --- A rough Latin -> Tamil spelling, for titles typed the way they are said ("por thozhil pazhagu") -------------------

const CONSONANTS: [string, string][] = [
  ['zh', 'ழ'], ['sh', 'ஷ'], ['ch', 'ச'], ['th', 'த'], ['dh', 'த'], ['bh', 'ப'], ['kh', 'க'], ['gh', 'க'], ['ng', 'ங'], ['nj', 'ஞ'],
  ['k', 'க'], ['g', 'க'], ['c', 'ச'], ['s', 'ச'], ['j', 'ஜ'], ['t', 'ட'], ['d', 'ட'], ['p', 'ப'], ['b', 'ப'], ['m', 'ம'],
  ['y', 'ய'], ['r', 'ர'], ['l', 'ல'], ['v', 'வ'], ['w', 'வ'], ['n', 'ன'], ['h', 'ஹ'],
];
const PULLI = '்';

interface VowelForm {
  independent: string;
  sign: string;
}

function vowelTable(longEO: boolean): [string, VowelForm][] {
  return [
    ['aa', { independent: 'ஆ', sign: 'ா' }],
    ['ai', { independent: 'ஐ', sign: 'ை' }],
    ['au', { independent: 'ஔ', sign: 'ௌ' }],
    ['ii', { independent: 'ஈ', sign: 'ீ' }],
    ['ee', { independent: 'ஈ', sign: 'ீ' }],
    ['uu', { independent: 'ஊ', sign: 'ூ' }],
    ['oo', { independent: 'ஊ', sign: 'ூ' }],
    ['a', { independent: 'அ', sign: '' }],
    ['i', { independent: 'இ', sign: 'ி' }],
    ['u', { independent: 'உ', sign: 'ு' }],
    ['e', longEO ? { independent: 'ஏ', sign: 'ே' } : { independent: 'எ', sign: 'ெ' }],
    ['o', longEO ? { independent: 'ஓ', sign: 'ோ' } : { independent: 'ஒ', sign: 'ொ' }],
  ];
}

function transliterateWord(word: string, wantLongEO: boolean, longFinalA: boolean): string {
  // A one-syllable word ("por", "ven") has its long o or e.
  const longEO = wantLongEO || (word.match(/[aeiou]+/g) ?? []).length === 1;
  const vowels = vowelTable(longEO);
  let out = '';
  let pending: string | null = null; // a consonant waiting to learn its vowel
  const flush = (withPulli: boolean) => {
    if (pending) out += pending + (withPulli ? PULLI : '');
    pending = null;
  };
  let i = 0;
  while (i < word.length) {
    const rest = word.slice(i);
    // "mei": the vowel e then a y, as Tamil spells it (மெய்).
    if (rest.startsWith('ei')) {
      const sign = longEO ? 'ே' : 'ெ';
      out += pending ? pending + sign : longEO ? 'ஏ' : 'எ';
      pending = null;
      out += `ய${PULLI}`;
      i += 2;
      continue;
    }
    const vowel = vowels.find(([latin]) => rest.startsWith(latin));
    if (vowel) {
      const [latin, form] = vowel;
      const atEnd = i + latin.length >= word.length;
      if (pending) {
        const sign = latin === 'a' && atEnd && longFinalA ? 'ா' : form.sign;
        out += pending + sign;
        pending = null;
      } else {
        out += latin === 'a' && atEnd && longFinalA ? 'ஆ' : form.independent;
      }
      i += latin.length;
      continue;
    }
    const consonant = CONSONANTS.find(([latin]) => rest.startsWith(latin));
    if (consonant) {
      flush(true);
      // A word does not begin with the soft "ன": it is "ந".
      pending = consonant[0] === 'n' && out === '' ? 'ந' : consonant[1];
      i += consonant[0].length;
      continue;
    }
    flush(true);
    out += word[i];
    i += 1;
  }
  flush(true);
  return out;
}

/**
 * Likely Tamil spellings of a title typed in Latin letters, most likely first. A guess, not a transliteration standard:
 * it is only used to ask the catalogues one more question when the Latin spelling found nothing.
 */
export function tamilSpellings(text: string): string[] {
  const clean = text.trim().toLowerCase();
  if (!clean || /[^\u0000-\u024F]/.test(clean) || !/[a-z]/.test(clean)) return [];
  const words = clean.split(/\s+/).filter(Boolean);
  const variants = new Set<string>();
  for (const [longEO, longFinalA] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    variants.add(words.map((w) => transliterateWord(w, longEO, longFinalA)).join(' '));
  }
  // "l" for a title that says "zh" in Tamil ("meiyalagan" for மெய்யழகன்).
  if (!clean.includes('zh') && clean.includes('l')) {
    const swapped = words.map((w) => w.replace(/l/g, 'zh'));
    variants.add(swapped.map((w) => transliterateWord(w, false, false)).join(' '));
  }
  return [...variants];
}
