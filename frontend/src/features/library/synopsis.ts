// Catalogue descriptions often open with publisher copy rather than the story: a press quote
// with its attribution, or an ALL-CAPS line ("NEW YORK TIMES BESTSELLER •"). Those are trimmed
// for display only; anything else, including a description that is itself a quotation, is
// shown as it came.

const CAPS_TOKEN = /^[^\s\p{Ll}]+$/u;
const CONNECTOR = /^(on|of|the|and|for|in|a|an|at|by|from|to)$/;

/** Leading run of tokens with no lowercase letters ("WINNER OF THE HUGO AWARD 2016 •"). */
function stripCapsRun(text: string): string {
  const tokens = text.split(/\s+/);
  let n = 0;
  while (n < tokens.length && CAPS_TOKEN.test(tokens[n]!)) n++;
  // "I" or "A" opening the next sentence ("... OZAWA I was born") belongs to it.
  while (n > 0 && /^\p{Ll}/u.test(tokens[n] ?? '')) n--;
  const letters = tokens.slice(0, n).join('').replace(/[^\p{Lu}]/gu, '').length;
  // A shouted sentence ("I AM NOT A MONSTER.") is the book's own words, not a banner.
  const isSentence = /[.!?]["”’]?$/.test(tokens[n - 1] ?? '');
  return n >= 3 && letters >= 12 && !isSentence ? tokens.slice(n).join(' ') : text;
}

/** A leading `"Quote." - Source on Title (Notes)` blurb. */
function stripPressQuote(text: string): string {
  const quote = /^["“][^"”]{1,400}["”]\s*[-—–―]+\s*/.exec(text);
  if (!quote) return text;
  let rest = text.slice(quote[0].length);
  // The attribution: capitalised words, short connectors and parentheticals, up to the
  // next ALL-CAPS run (which stripCapsRun takes) or the first ordinary sentence.
  for (let guard = 0; guard < 25 && rest; guard++) {
    const paren = /^\([^)]{0,200}\)\s*/.exec(rest);
    if (paren) {
      rest = rest.slice(paren[0].length);
      continue;
    }
    const [word = '', next = ''] = rest.split(/\s+/, 2);
    const isCaps = CAPS_TOKEN.test(word) && /\p{Lu}{2}/u.test(word);
    if (isCaps && CAPS_TOKEN.test(next) && /\p{Lu}{2}/u.test(next)) break;
    if (!/^\p{Lu}/u.test(word) && !CONNECTOR.test(word)) break;
    // A capitalised word followed by a lowercase one starts a sentence ("This is the way").
    if (/^\p{Lu}\p{Ll}/u.test(word) && /^\p{Ll}/u.test(next) && !CONNECTOR.test(next)) break;
    rest = rest.slice(word.length).trimStart();
  }
  return rest;
}

const ACCOLADE_LEAD = /^(?:winners? of|finalists? for|shortlisted for|longlisted for|nominated for|now a (?:major )?(?:motion picture|netflix|hbo|tv|film)|soon to be (?:a|an)\b|a major motion picture|the (?:major )?motion picture|the (?:\w+\s+){0,2}new (?:novel|book)\b|the (?:#?1\s+)?(?:international\s+|worldwide\s+)?bestsell)\b/i;
// Optionally behind a shouted banner ("MAJOR MOTION PICTURE directed by ...").
const FILM_LEAD = /^(?:\p{Lu}[\p{Lu}'’-]*\s+){0,4}(?:(?:[Tt]he\s+)?(?:PICTURE|[Pp]icture)\s+)?(?:[Dd]irected by|[Ss]tarring)\b/u;

/** An opening award line or film tie-in ("Winner of the 2021 Prize A SUNDAY TIMES BESTSELLER", "PICTURE directed by ... starring ..."). */
function stripAccolade(text: string): string {
  const film = FILM_LEAD.test(text);
  if (!film && !ACCOLADE_LEAD.test(text)) return text;
  const tokens = text.split(/\s+/);
  const isCaps = (t: string | undefined) => Boolean(t) && /^\p{Lu}{2,}/u.test(t!) && CAPS_TOKEN.test(t!);
  // Up to a shouted banner that follows, an ellipsis, or the end of the first sentence.
  // (A film banner's own caps are part of what goes, so only a later banner ends it.)
  let cut = tokens.findIndex((t, i) => i > (film ? 3 : 0) && isCaps(t) && isCaps(tokens[i + 1]));
  const stop = tokens.findIndex((t, i) => i > 0 && (/(?:…|\.\.\.)$/.test(t) || (/[.!?]["”’]?$/.test(t) && /^\p{Lu}/u.test(tokens[i + 1] ?? ''))));
  if (stop >= 0 && (cut < 0 || stop < cut)) cut = stop + 1;
  return cut > 0 ? tokens.slice(cut).join(' ') : text;
}

/** Leading review fragments ("'A marvel of imagination…' NEW YORK TIMES"): a quotation followed by a dash, a shouted source or another quotation. */
function stripReviewQuotes(text: string): string {
  let rest = text;
  for (let guard = 0; guard < 12; guard++) {
    const m = /^['‘“"]([^'‘’"“”]{5,300})['’”"]\s*(?=[-—–―]|\p{Lu}{2}|['‘“"])/u.exec(rest);
    if (!m) break;
    rest = rest.slice(m[0].length).replace(/^[-—–―]+\s*/, '');
  }
  return rest;
}

/** Markdown emphasis some catalogues send ("**From the *New York Times* bestselling...**"). */
function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/gs, '$1')
    .replace(/__(.+?)__/gs, '$1')
    .replace(/(^|[\s(“"])\*(?!\s)(.+?)(?<!\s)\*(?=[\s.,;:!?)”"]|$)/gm, '$1$2')
    .replace(/(^|[\s(“"])_(?!\s)(.+?)(?<!\s)_(?=[\s.,;:!?)”"]|$)/gm, '$1$2');
}

/** Bookseller bullet points ("* Cult classic - 156,000 copies sold * Film deal soon * The story..."): the blurb is the longest piece. */
function stripBulletBanner(text: string): string {
  if (!text.startsWith('*')) return text;
  const pieces = text.split(/\s*\*\s+/).map((p) => p.trim()).filter(Boolean);
  if (pieces.length < 2) return text;
  const longest = pieces.reduce((a, b) => (b.length > a.length ? b : a));
  return longest.length >= 80 ? longest : text;
}

export function cleanSynopsis(text: string): string {
  // ("Reprint." is a catalogue edition note stuck on the end.)
  const original = stripBulletBanner(stripMarkdown(text.trim())).replace(/\s*\bReprint\.?$/i, '');
  let current = original;
  for (let i = 0; i < 4; i++) {
    const next = stripCapsRun(stripAccolade(stripReviewQuotes(stripPressQuote(current)))).replace(/^[_\-–—•·.…\s]+/, '').trim();
    if (next === current) break;
    current = next;
  }
  // Never leave a stub: if most of it went, the "copy" was probably the description.
  const cleaned = current.length >= 80 && current.length >= original.length * 0.4 ? current : original;
  // A catalogue's lowercase start ("a victorian epic") is a copy slip, not a style.
  return cleaned.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}
