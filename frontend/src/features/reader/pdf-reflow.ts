// A PDF's text keeps the line breaks of its printed page, which land mid-sentence on a page of another width.
// Each such break becomes a space: one character for one, so saved places and highlights still fit.

const ENDS_SENTENCE = /[.!?…]['’"”)\]]*$/;
const OPENS_SPEECH = /^['‘"“—–]/;

export function unwrapLines(text: string): string {
  const lines = text.split('\n');
  const lengths = lines.map((l) => l.trim().length).filter(Boolean).sort((a, b) => a - b);
  // A full line of this book's page: most lines of running text are about this long.
  const full = lengths[Math.floor(lengths.length * 0.8)] ?? 0;
  return lines.reduce((out, line, i) => {
    if (i === 0) return line;
    const before = lines[i - 1]!.trim();
    const after = line.trim();
    const paragraphGap = !before || !after;
    // A sentence that ends on a short line, or before speech, ends its paragraph; so does a lone heading line.
    const ended = ENDS_SENTENCE.test(before) && (OPENS_SPEECH.test(after) || before.length < full * 0.7);
    const heading = before.length < full * 0.4 && !/[,;]$/.test(before) && /^[\p{Lu}\p{N}'‘"“]/u.test(after);
    return `${out}${paragraphGap || ended || heading ? '\n' : ' '}${line}`;
  }, '');
}
