// Turns what Tesseract found on one scanned page into reading text: only lines it is sure of (the
// ornaments, illustrations and smudges on a scanned page come back as short lines of nonsense
// with a low confidence), joined into paragraphs instead of the page's own hard-wrapped lines.

export interface OcrWord {
  text: string;
  confidence: number;
}

export interface OcrLine {
  text: string;
  /** The line's words, when known: a doubtful word inside a good line is dropped on its own. */
  words?: OcrWord[];
  /** 0-100, Tesseract's own certainty about the line. */
  confidence: number;
  bbox: { x0: number; x1: number };
}

// Real printed lines score in the 90s even in Tamil; the noise scores under 50.
export const MIN_LINE_CONFIDENCE = 70;

// A line that stops this far short of the page's right edge ended a paragraph; one that starts this
// far in from the left edge began one.
const SHORT_LINE_FRACTION = 0.12;
const INDENT_FRACTION = 0.06;

// Inside a line Tesseract is sure of, the odd word is still junk: a stray vowel sign with no letter
// under it, a lone digit or bar, a one-letter fragment. Those come back with a low word confidence.
const MIN_WORD_CONFIDENCE = 60;
const SHORT_WORD_CONFIDENCE = 85;
const SYMBOL_WORD_CONFIDENCE = 90;

/** The word as it should be read, or null when it is noise. */
export function cleanWord(word: OcrWord): string | null {
  // A combining mark (a Tamil vowel sign, a virama) at the start has lost its letter: drop the mark.
  const text = word.text.trim().replace(/^[\p{M}\u200c\u200d]+/u, '');
  if (!text || text.includes('|')) return null;
  const letters = [...text].filter((c) => /[\p{L}\p{M}]/u.test(c)).length;
  // Only digits and punctuation: a page number is fine, a lone "1" or "8" inside a sentence is not.
  if (letters === 0) return word.confidence >= SYMBOL_WORD_CONFIDENCE && [...text].length >= 2 ? text : null;
  if (word.confidence < MIN_WORD_CONFIDENCE) return null;
  if ([...text].length < 3 && word.confidence < SHORT_WORD_CONFIDENCE) return null;
  return text;
}

// Words, not a row of symbols: mostly letters (with the vowel signs that Tamil, Hindi and the like
// write as separate marks), and more than a stray one.
function looksLikeWords(text: string): boolean {
  const chars = [...text.replace(/\s/g, '')];
  const letters = chars.filter((c) => /[\p{L}\p{M}]/u.test(c)).length;
  return letters >= 2 && letters / chars.length >= 0.6;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))]!;
}

export function readingTextFromLines(lines: OcrLine[]): string {
  const kept = lines
    .map((line) => ({
      ...line,
      text: (line.words ? line.words.map(cleanWord).filter((w): w is string => w !== null).join(' ') : line.text).replace(/\s+/g, ' ').trim(),
    }))
    .filter((line) => line.confidence >= MIN_LINE_CONFIDENCE && looksLikeWords(line.text));
  if (kept.length === 0) return '';

  const rights = kept.map((l) => l.bbox.x1).sort((a, b) => a - b);
  const lefts = kept.map((l) => l.bbox.x0).sort((a, b) => a - b);
  const right = percentile(rights, 0.9);
  const left = percentile(lefts, 0.1);
  const width = Math.max(1, right - left);

  const paragraphs: string[] = [];
  let current: string[] = [];
  kept.forEach((line, i) => {
    const startsParagraph = i > 0 && line.bbox.x0 - left > INDENT_FRACTION * width;
    if (startsParagraph && current.length > 0) {
      paragraphs.push(current.join(' '));
      current = [];
    }
    current.push(line.text);
    const endsParagraph = right - line.bbox.x1 > SHORT_LINE_FRACTION * width;
    if (endsParagraph) {
      paragraphs.push(current.join(' '));
      current = [];
    }
  });
  if (current.length > 0) paragraphs.push(current.join(' '));
  return paragraphs.join('\n\n');
}
