import type { AIIntent } from '../../../intent/AIIntent';
import { IntentParameterType } from '../../../intent/IntentParameterType';
import { IntentTargetType } from '../../../intent/IntentTargetType';
import { BookIntent } from '../intent/BookIntent';
import { toStatus, isPausedWord } from '../data/status';
import { statedScore } from '../pipeline/patterns';
import { mainTitle, matchShelf, norm, titleScore } from '../text/match';

// Plain one-step commands, read without the model: "add piranesi", "rate dune 4",
// "finished circe", "note for dune: ...", "put dune on my sci-fi shelf". Deliberately strict:
// anything that doesn't fit exactly goes to the model.

const intent = (type: string, targets: AIIntent['targets'], parameters: AIIntent['parameters'] = []): AIIntent => ({
  type,
  confidence: 1,
  targets,
  parameters,
});
const bookT = (name: string) => ({ type: IntentTargetType.Book, name });
const libraryT = (name: string) => ({ type: IntentTargetType.Library, name });
const shelfT = (name: string) => ({ type: IntentTargetType.Collection, name });

// Chat filler that isn't part of a title: "dnf'd circe tbh", "rate it 5 actually".
const TRAILING_FILLER =
  /(?:\s+(?:tbh|lol|lmao|honestly|already|actually|anyway|rn|right now|please|pls|too|as well|instead|again|haha|now|then|ok|okay))+\s*$/i;

const clean = (s: string) =>
  s
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/[.!?]+$/, '')
    .replace(TRAILING_FILLER, '')
    .trim();

const REVIEW_LABEL = /^(?:my\s+)?review\s*[:-]\s*/i;

// "started reading circe": "started" is the verb and "reading" is filler before the title,
// not part of it -- without the optional group, "reading" fell into the title match and the
// whole phrase was searched for as "reading circe" (R5-05).
const STATUS_VERBS =
  /^(?:i\s*(?:'m|m|am|have|'ve)?\s*)?(?:just\s+|finally\s+|now\s+|actually\s+|currently\s+)*(started|starting|start|began|begun|finished|finsihed|finshed|finihsed|completed|dnf'?d|dnf|gave up on|giving up on|abandoned|dropped|quit|am reading|'m reading|reading)(?:\s+reading)?\s+(.+)$/i;

/**
 * "dune and circe", "dune, circe & piranesi" -> separate books -- but "Pride and Prejudice"
 * stays whole when the reader owns it. Adjacent pieces are rejoined whenever the joined text
 * is one of their titles.
 */
export function splitBookList(raw: string, ownedTitles: string[] = []): string[] {
  const whole = clean(raw);
  const score = (s: string) => Math.max(0, ...ownedTitles.map((t) => titleScore(s, t)));
  const isOwned = (s: string) => score(s) >= 80;
  if (!/,|\s(?:and|&)\s/i.test(whole) || isOwned(whole)) return [whole];
  const pieces = whole.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+/i).map(clean).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const joined = i + 1 < pieces.length ? `${pieces[i]} and ${pieces[i + 1]}` : undefined;
    // "pride" opens "Pride and Prejudice", but the joined words name it better.
    if (joined && isOwned(joined) && score(joined) > score(pieces[i]!)) {
      out.push(joined);
      i++;
    } else {
      out.push(pieces[i]!);
    }
  }
  // Split only into books the reader actually has; otherwise "and" may be part of a title
  // nobody here knows, and the model (or "isn't in your library") is the better answer.
  return out.every(isOwned) ? out : [whole];
}

/**
 * Owned titles that contain commas or "and" ("Tomorrow, and Tomorrow, and Tomorrow") are
 * swapped for placeholders before a message is cut into clauses, so their punctuation can't
 * split them. Matching forgives missing punctuation and case.
 */
function maskTitles(message: string, ownedTitles: string[]): { text: string; restore: (s: string) => string } {
  const masked: string[] = [];
  let text = message;
  const risky = ownedTitles.filter((t) => /,|;|\s(?:and|&)\s/i.test(t)).sort((a, b) => b.length - a.length);
  for (const title of risky) {
    const words = title
      .split(/[\s,;:&]+/)
      .filter(Boolean)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[\\s,;:&]+')}(?![\\p{L}\\p{N}])`, 'giu');
    text = text.replace(pattern, () => {
      masked.push(title);
      return `⟦${masked.length - 1}⟧`;
    });
  }
  const restore = (s: string) => s.replace(/⟦(\d+)⟧/g, (_m, i: string) => masked[Number(i)] ?? '');
  return { text, restore };
}

/** One clause -> one intent per book (or a status + rating pair), or undefined. */
export function parseCommand(clause: string, ownedTitles: string[] = [], shelfNames: string[] = []): AIIntent[] | undefined {
  const parsed = parseSingle(clause, ownedTitles, shelfNames);
  if (!parsed) return undefined;
  // A list of books in one command becomes one intent per book.
  return parsed.flatMap((i) => {
    const target = i.targets.find((t) => t.type === IntentTargetType.Book || t.type === IntentTargetType.Library);
    if (!target) return [i];
    const books = splitBookList(target.name, ownedTitles);
    return books.map((name) => ({ ...i, targets: i.targets.map((t) => (t === target ? { ...t, name } : t)) }));
  });
}

const LIBRARY_PLACE = /^(?:my\s+)?(?:library|list|reading list|want to read list|tbr)$/i;

function parseSingle(clause: string, ownedTitles: string[] = [], shelfNames: string[] = []): AIIntent[] | undefined {
  const text = clean(clause);
  // What a note or review says is the reader's own words: not trimmed like a title is.
  const typed = clause.trim().replace(/^["'“”]+|["'“”]+$/g, '');
  if (!text) return undefined;
  let m: RegExpMatchArray | null;

  if ((m = text.match(/^(?:please\s+)?(?:create|make|start|add)\s+(?:a\s+)?(?:new\s+)?shelf\s+(?:called|named)\s+(.+)$/i))) {
    return [intent(BookIntent.CreateShelf, [shelfT(clean(m[1]!))])];
  }
  // "put the hobbit and klara on a new shelf called book club": the shelf is made, then the books go on it.
  if ((m = text.match(/^(?:please\s+)?(?:put|add|move|shelve|file|stick)\s+(.+?)\s+(?:on|onto|to|in|into)\s+(?:a\s+)?new\s+(?:shelf|list|collection)\s+(?:called|named)\s+(.+)$/i))) {
    const shelfName = clean(m[2]!);
    return [
      intent(BookIntent.CreateShelf, [shelfT(shelfName)]),
      ...splitBookList(m[1]!, ownedTitles).map((book) => intent(BookIntent.OrganizeShelf, [shelfT(shelfName), bookT(clean(book))])),
    ];
  }
  // "put piranesi on winter tbr": a shelf the reader has, by its exact name, is a shelf even when its name reads like a
  // status ("tbr", "finished", "reading"). Checked before anything reads the words as a status.
  if ((m = text.match(/^(?:please\s+)?(?:put|add|move|shelve|file|stick)\s+(.+?)\s+(?:on|onto|to|in|into|under)\s+(?:my\s+|the\s+)?(.+?)(?:\s+shelf)?$/i))) {
    const shelf = shelfNames.find((name) => norm(name) === norm(m![2]!));
    if (shelf) return [intent(BookIntent.OrganizeShelf, [shelfT(shelf), bookT(clean(m[1]!))])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:take|remove|move)\s+(.+?)\s+(?:off|out of|from)\s+(?:my\s+|the\s+)?(.+?)\s+shelf$/i))) {
    return [intent(BookIntent.OrganizeShelf, [shelfT(clean(m[2]!)), bookT(clean(m[1]!))], [{ type: IntentParameterType.Boolean, value: false }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:put|add|move|shelve|file)\s+(.+?)\s+(?:on|onto|to|in|into|under)\s+(?:my\s+|the\s+)?(.+?)\s+shelf$/i))) {
    return [intent(BookIntent.OrganizeShelf, [shelfT(clean(m[2]!)), bookT(clean(m[1]!.replace(/\s+back$/i, '')))])];
  }
  // "want to read the left hand of darkness", "i also wanna read dune": the book goes on the Want to Read list.
  if ((m = text.match(/^(?:i\s+)?(?:also\s+)?(?:really\s+)?(?:want to|wanna|plan to|hope to|going to|gonna)\s+read\s+(.+)$/i)) && !/^(?:something|anything|more|a (?:good |new |short )?(?:book|novel)|books|some|another|one|it|this|that|what)\b/i.test(m[1]!) && !/[?]/.test(text)) {
    return [intent(BookIntent.AddBook, [libraryT(clean(m[1]!))])];
  }
  // "add the hobbit to my want to read", "add circe to finished": the book is added with that status.
  if ((m = text.match(/^(?:please\s+)?(?:add|save)\s+(.+?)\s+(?<!\bwant\s)(?:to|on|onto|in|into)\s+(?:my\s+)?(want to read|to read|tbr|reading list|wish ?list|currently reading|finished|read|dnf)(?:\s+(?:list|shelf|pile))?$/i)) && !/\bshelf\b/i.test(text) && !shelfNames.some((n) => norm(n) === norm(m![2]!))) {
    const status = toStatus(m[2]!) ?? 'WANT_TO_READ';
    return [
      intent(BookIntent.AddBook, [libraryT(clean(m[1]!))]),
      ...(status === 'WANT_TO_READ' ? [] : [intent(BookIntent.SetStatus, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Status, value: status }])]),
    ];
  }
  // "put circe on comfort reads", "add circe to comfort reads": a shelf without the word
  // "shelf". "add" needs a shelf the reader has (otherwise "add X to Y" may be a title);
  // a status ("put it on hold", "move it to reading") is a status.
  if ((m = text.match(/^(?:please\s+)?(put|shelve|file|move|add)\s+(.+?)\s+(on|onto|to|in|into|under)\s+(?:my\s+|the\s+)?(.+)$/i))) {
    const [, verb, rawBook, prep, place] = m as unknown as [string, string, string, string, string];
    // "put dune back on sci-fi": "back" is filler, not part of the title (R11-03).
    const book = rawBook.replace(/\s+back$/i, '');
    const status = toStatus(place);
    const paused = isPausedWord(`${prep} ${place}`);
    const known = matchShelf(place, shelfNames.map((name) => ({ name })));
    // "add circe to book club": Circe is theirs, and "circe to book club" names no book of theirs.
    const score = (s: string) => Math.max(0, ...ownedTitles.map((t) => titleScore(s, t)));
    const whole = text.replace(/^(?:please\s+)?\S+\s+/i, '');
    const ownBook = score(book) >= 80 && score(whole) < score(book);
    if ((status || paused) && /^(put|move)$/i.test(verb)) {
      return [intent(BookIntent.SetStatus, [bookT(clean(book))], [{ type: IntentParameterType.Status, value: status ?? `${prep} ${place}` }])];
    }
    if (!status && !paused && !LIBRARY_PLACE.test(place) && (known || ownBook || !/^add$/i.test(verb))) {
      return [intent(BookIntent.OrganizeShelf, [shelfT(known?.name ?? clean(place)), bookT(clean(book))])];
    }
  }
  if ((m = typed.match(/^(?:please\s+)?(?:add\s+(?:a\s+)?note|note)\s+(?:for|on|to|about)\s+(.+?)\s*:\s*(.+)$/i))) {
    return [intent(BookIntent.AddNote, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Text, value: m[2]!.trim() }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:favou?rite|star)\s+(.+)$/i)) || (m = text.match(/^(?:please\s+)?(?:mark|make|set)\s+(.+?)\s+(?:as\s+)?(?:a\s+)?favou?rite$/i))) {
    return [intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Boolean, value: true }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:delete|remove|clear)\s+(?:my\s+)?(?:review|rating)\s+(?:of|for|on)\s+(.+)$/i))) {
    return [intent(BookIntent.DeleteReview, [bookT(clean(m[1]!))])];
  }
  if ((m = typed.match(/^(?:please\s+)?review\s+(?:for\s+|of\s+|on\s+)?(.+?)\s+(\d)\s*(?:stars?|\/\s*5)\s*[:,-]\s*(.+)$/i)) && Number(m[2]) >= 0 && Number(m[2]) <= 5) {
    return [
      intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [
        { type: IntentParameterType.Rating, value: Number(m[2]) },
        { type: IntentParameterType.Text, value: m[3]!.trim() },
      ]),
    ];
  }
  if ((m = typed.match(/^(?:please\s+)?review\s+(?:for\s+|of\s+|on\s+)?(.+?)\s*:\s*(.+)$/i))) {
    // "review for X: loved it, 5 stars. DNF'd? no never": the stars are a rating; a short question tacked on after them is not part of the review.
    const body = m[2]!.trim();
    const tail = body.match(/^(.*?)[\s,.;-]*\b([1-5])\s*(?:stars?|\/\s*5)\b[.!]?\s*([^.]*\?.*)?$/i);
    if (tail && tail[1]!.trim().split(/\s+/).length >= 2) {
      return [
        intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [
          { type: IntentParameterType.Rating, value: Number(tail[2]) },
          { type: IntentParameterType.Text, value: tail[1]!.trim() },
        ]),
      ];
    }
    return [intent(BookIntent.ReviewBook, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Text, value: body }])];
  }
  if ((m = text.match(/^(?:actually\s+|no\s+)?(?:please\s+)?(?:make|change|set|update)\s+(that|it|this(?:\s+one)?|that one|.+?)\s+(?:to\s+|a\s+)?(\d+(?:\.\d+)?)\s*(?:stars?|\/\s*5)?$/i)) || (m = text.match(/^(.+?)\s+(?:should|ought to)\s+(?:be|have)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:stars?|\/\s*5)?(?:\s*,?\s*not\s+\d+(?:\.\d+)?(?:\s*stars?)?)?$/i))) {
    const stars = Number(m[2]);
    if (stars >= 0 && stars <= 5) return [intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Rating, value: stars }])];
  }
  if ((m = text.match(/^(?![^\d]*\b(?:finished|completed|started|starting|reading|dnf|dnf'd|gave up|dropped)\b)(?!(?:just|finally|now|actually|rate|rated|give|gave|review|note|mark|set|make|put|add|finished|completed|started|starting|start|began|begun|reading|dnf|dropped|quit|abandoned|i|im|i'm|it|it's|its|loved|hated)\b)([a-z][^\d,]*?)\s+(\d)\s*(?:stars?|\/\s*5)$/i)) && Number(m[2]) <= 5) {
    return [intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Rating, value: Number(m[2]) }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:i\s+)?(?:rate|rated|give|gave)\s+(.+?)\s+(?:a\s+)?(\d+(?:\.\d+)?)(?:\s*(?:\/\s*(?:5|10)|out of (?:5|10)|stars?))?(?:\s*[,.:;-]+\s*(.+))?$/i))) {
    const score = statedScore(text);
    const value = score ? (score.scale === 10 ? score.value / 2 : score.value) : Number(m[2]);
    let comment = m[3]?.trim().replace(REVIEW_LABEL, '');
    const favourite = Boolean(comment && FAVOURITE_IT.test(comment));
    if (comment && favourite) comment = comment.replace(FAVOURITE_IT, '').trim() || undefined;
    return [
      intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [
        { type: IntentParameterType.Rating, value },
        ...(comment ? [{ type: IntentParameterType.Text, value: comment }] : []),
        ...(favourite ? [{ type: IntentParameterType.Boolean, value: true }] : []),
      ]),
    ];
  }
  if ((m = text.match(/^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:remove|delete|get rid of)\s+(.+?)(?:\s+from\s+(?:my\s+)?library)?$/i)) && !/\b(review|rating|note|shelf)\b/i.test(text)) {
    return [intent(BookIntent.RemoveBook, [bookT(clean(m[1]!.replace(/,\s*(?:i|it|because|cos|since|too|not|never|didn'?t|don'?t|do not|no longer)\b.*$/i, '')))])];
  }
  // "put project hail mary as currently reading", "set dune to finished": a status, not a shelf.
  if ((m = text.match(/^(?:please\s+)?(?:put|set|make|move)\s+(.+?)\s+(?:as|to)\s+(?:a\s+)?(currently reading|reading|finished|want to read|did not finish|dnf)$/i)) && toStatus(m[2]!) && !/\bshelf\b/i.test(text) && !shelfNames.some((n) => norm(n) === norm(m![2]!))) {
    return [intent(BookIntent.SetStatus, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Status, value: toStatus(m[2]!)! }])];
  }
  // "mark it dnf" (no "as"), and "it's a dnf" about the book the clause before named.
  if ((m = text.match(/^(?:please\s+)?mark\s+(.+?)\s+(?:as\s+)?(dnf|did not finish|finished|done|read|reading|abandoned|dropped)$/i)) && toStatus(m[2]!)) {
    return [intent(BookIntent.SetStatus, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Status, value: toStatus(m[2]!)! }])];
  }
  if ((m = text.match(/^(?:it'?s|its|it is)\s+(?:a\s+|now\s+)?(dnf|did not finish|finished|done)$/i)) && toStatus(m[1]!)) {
    return [intent(BookIntent.SetStatus, [bookT('it')], [{ type: IntentParameterType.Status, value: toStatus(m[1]!)! }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:mark|set|move)\s+(.+?)\s+(?:as|to)\s+(.+)$/i))) {
    const raw = m[2]!.replace(/\s+(?:because|since)\b.*$/i, '');
    const status = toStatus(raw);
    if (status || isPausedWord(raw)) return [intent(BookIntent.SetStatus, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Status, value: status ?? raw }])];
  }
  if ((m = text.match(STATUS_VERBS))) {
    const verb = m[1]!.toLowerCase();
    let rest = m[2]!;
    const score = statedScore(rest);
    // "finished piranesi, 5 stars, the house was unforgettable": the words after the score are a review.
    const scored = rest.match(/^(.*?)[,.;:-]?\s*(?:it'?s\s+(?:a\s+)?|gave it\s+(?:a\s+)?)?\d+(?:\.\d+)?\s*(?:\/\s*(?:5|10)|out of (?:5|10)|stars?)\s*[,.;:!-]*\s*(.*)$/i);
    let comment: string | undefined;
    if (score && scored) {
      // "finished klara yesterday, loved it, 4 stars": the title stops at the first comma too;
      // what sits between it and the score is part of the comment, not the title (R11-03).
      const [title, ...between] = scored[1]!.split(/\s*[,;]\s*/);
      rest = title ?? scored[1]!;
      comment = [...between, scored[2]?.trim()].filter(Boolean).join(', ').replace(REVIEW_LABEL, '') || undefined;
    } else {
      // "finished circe, loved it": the title stops at the comma.
      rest = rest.split(/\s*[,;]\s*/)[0] ?? rest;
    }
    // "finished circe last night": when, for the finish date (R4-05).
    const when = /\b(last night|yesterday)\b/i.exec(rest)?.[1];
    rest = rest.replace(/\s+(?:last night|today|yesterday|this morning|this week|finally|at last)$/i, '');
    // "Klara and the Sun around halfway": one of their titles, then how far they got.
    rest = rest.replace(/\s+(?:around|about|at|after|just past|past|only)?\s*(?:halfway(?: through)?|midway|the (?:start|beginning|middle|end)|(?:page|p\.)\s*\d+|\d+\s*(?:pages|chapters|%)(?: in)?|chapter \d+)$/i, '');
    const said = norm(rest);
    const ownedLead = ownedTitles
      .map((t) => ({ t, key: norm(mainTitle(t)) }))
      .filter(({ key }) => key.length >= 3 && said.startsWith(`${key} `))
      .sort((a, b) => b.key.length - a.key.length)[0];
    // "finished dune and circe": the other book after the "and" is not trailing words to drop.
    if (ownedLead && !/^and\s/i.test(said.slice(ownedLead.key.length).trim())) rest = ownedLead.t;
    let favourite = false;
    if (comment && FAVOURITE_IT.test(comment)) {
      favourite = true;
      comment = comment.replace(FAVOURITE_IT, '').trim() || undefined;
    }
    const status = toStatus(verb.replace(/^'m /, ''));
    if (!status) return undefined;
    const out = [
      intent(BookIntent.SetStatus, [bookT(clean(rest))], [
        { type: IntentParameterType.Status, value: status },
        ...(when ? [{ type: IntentParameterType.Date, value: when.toLowerCase() }] : []),
      ]),
    ];
    if (score) {
      out.push(
        intent(BookIntent.RateBook, [bookT(clean(rest))], [
          { type: IntentParameterType.Rating, value: score.scale === 10 ? score.value / 2 : score.value },
          ...(comment ? [{ type: IntentParameterType.Text, value: comment }] : []),
        ]),
      );
    }
    if (favourite) {
      const rating = out.find((i) => i.type === BookIntent.RateBook);
      if (rating) rating.parameters.push({ type: IntentParameterType.Boolean, value: true });
      else out.push(intent(BookIntent.RateBook, [bookT(clean(rest))], [{ type: IntentParameterType.Boolean, value: true }]));
    }
    return out;
  }
  // "add circe as finished": the book is added, then given that status.
  if ((m = text.match(/^(?:please\s+)?(?:add|save|track)\s+(.+?)\s+as\s+(?:a\s+)?(finished|read|completed|done|reading|currently reading|want to read|to read|tbr|dnf|did not finish|paused|on hold)$/i)) && !/\bshelf\b/i.test(text)) {
    const status = toStatus(m[2]!);
    if (status) return [intent(BookIntent.AddBook, [libraryT(clean(m[1]!))]), intent(BookIntent.SetStatus, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Status, value: status }])];
  }
  // "rate the stand", "i want to rate circe": no number was said, so none is made up; the rating tool asks how many stars.
  if ((m = text.match(/^(?:please\s+)?(?:i\s+)?(?:(?:want|wanna|would like|need|'d like)\s+to\s+)?rate\s+(?!.*(?:\d|\b(?:one|two|three|four|five|half|stars?)\b))(.+)$/i)) && !/\b(?:my|all|every|the books?)\b.*\bbooks?\b/i.test(text)) {
    return [intent(BookIntent.RateBook, [bookT(clean(m[1]!))], [{ type: IntentParameterType.Rating, value: '' }])];
  }
  if ((m = text.match(/^(?:please\s+)?(?:add|save|track)\s+(.+?)(?:\s+to\s+(?:my\s+)?(?:library|want to read list|reading list|to read list|wish ?list|list|tbr))?$/i)) && !/\bshelf\b/i.test(text)) {
    return [intent(BookIntent.AddBook, [libraryT(clean(m[1]!))])];
  }
  return undefined;
}

/** "add dune and mark it reading" -> clauses; undefined when splitting would be a guess. */
export function splitClauses(message: string): string[] {
  return message
    .split(/\s*(?:;|\.\s+|,\s+(?=(?:can you |could you |please )?(?:move|put|shelve|file|mark|rate|add|remove|delete|favou?rite|dnf|dropped|abandoned|finished|started|gave up on)\b)|,?\s+and then\s+|,?\s+then\s+|,?\s+also\s+|,\s*and\s+|\s+and\s+(?=(?:i\s+)?(?:also\s+)?(?:want to|wanna)\s+read\b)|\s+and\s+(?=(?:i'?m|im|i am)\s+(?:currently\s+)?reading\b)|\s+and\s+(?=(?:can you |could you |would you |please )?(?:(?:i(?:'ve| have|'m| am)?|im)\s+(?:just\s+|finally\s+)?(?=started|finished|began|dnf|dropped|abandoned|reading|completed)\b)?(?:add|rate|mark|set|put|take|remove|delete|note|review|start|started|finish|finished|dnf|dropped|abandoned|paused|began|begin|create|make|gave up|picked up|move|shelve|file|stick|favou?rite)\b))\s*/i)
    .map((c) =>
      c
        .trim()
        .replace(/^(?:(?:no|nope)[\s,]+)?(?:i meant|i mean)\b[\s,]*/i, '')
        .replace(/^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?=(?:move|put|add|mark|rate|shelve|file|remove|delete|favou?rite|start|finish)\b)/i, '')
        .replace(/^(?:(?:and|also|then|ok|okay|so|oh|well|btw|plus|but|alright|right)\b[\s,]*)+/i, '')
        // "loved it 5 stars": the rating alone; "... lol", "... next": filler after the command.
        .replace(/^(?:i\s+)?(?:loved it|love it|loved|gave it|liked it)[\s,]+(?=(?:\d|one|two|three|four|five)\b)/i, '')
        .replace(/[\s,]+(?:lol|haha|lmao|tbh|next|right now|too|thanks|thx)\s*$/i, '')
        .trim(),
    )
    .filter(Boolean);
}

// "make a shelf called X and add BOOK to it": parseSingle's own shelf
// patterns all require a literal trailing "...shelf", which "to it" (a
// pronoun for the shelf a just-processed clause created) never has, so
// that clause fell through to undefined -- kicking the *whole* message to
// the model, which doesn't always reliably keep the OrganizeShelf intent
// either (R10-01's original report, and reproduced again after that fix:
// consistently dropped the shelf-add silently for an "and"-containing
// title + "to it"). Resolved deterministically here instead, with
// cross-clause state parseSingle doesn't have.
// "make a note that dana's first trip back is brutal": the note is about the book the clause before it named.
const NOTE_THAT = /^(?:please\s+)?(?:(?:make|add|leave|write|jot down|save|put|drop)\s+(?:a\s+)?)?note(?:\s+(?:that|saying)|\s*:)\s*(.+)$/i;

// A reason tacked on after a command ("... dont need it", "because it was too slow") is not a command.
const JUST_A_REASON = /^(?:because\b.*|(?:i\s+)?(?:don'?t|do not|no longer) (?:need|want|like) (?:it|that|this|them)(?: anymore)?|it(?: was|'s| is) (?:too |so |really )?\w+(?: \w+)?|loved it|hated it)$/i;

// "its a bit dense tbh": a remark about the book, ahead of what the reader wants done.
const OPINION = /^(?:it'?s|its|it is|it was|this is|that was)\s+(?:a\s+bit\s+|a\s+little\s+|so\s+|really\s+|very\s+|kinda\s+|pretty\s+|quite\s+)?[\w'-]+(?:\s+[\w'-]+){0,2}$/i;

const PRONOUN_BOOK = /^(?:it|this|that|this one|that one|them)(?: back)?$/i;

const FAVOURITE_IT = /(?:^|[,;]\s*)(?:and\s+)?favou?rite\s+(?:it|this|that)\b[\s,]*/i;

const ADD_TO_IT = /^(?:please\s+)?(?:put|add|move|shelve|file)\s+(.+?)\s+(?:on it|onto it|to it|in it|into it|under it)\.?$/i;

/**
 * "gave piranesi 5 stars and klara 3" -> two ratings, one per book (the first score used to cover both books),
 * and a rating clause after a comma is its own clause.
 */
export function splitRatingList(message: string): string {
  const score = '(\\d+(?:\\.\\d+)?)(?:\\s*(?:stars?|\\/\\s*5))?';
  const list = new RegExp(`\\b(?:gave|give|rated|rate)\\s+(.+?)\\s+${score}\\s*(?:,\\s*(?:and\\s+)?|\\s+and\\s+)(.+?)\\s+${score}(?=\\s*(?:[.;,!]|$))`, 'i');
  return message
    .replace(/(\d\s*(?:stars?|\/\s*5))\s*,\s+(?=[a-z][^,\d]*\s\d\s*(?:stars?|\/\s*5)\b)/gi, '$1; ')
    .replace(/,\s+(?=(?:and\s+)?(?:gave|give)\b)/gi, '; ').replace(list, (_m, a: string, x: string, b: string, y: string) => `rate ${a} ${x}; rate ${b} ${y}`);
}

/** Every clause of a message as intents, or undefined if any clause isn't a plain command. */
export function parseCommands(message: string, ownedTitles: string[] = [], shelfNames: string[] = []): AIIntent[] | undefined {
  const { text: masked, restore } = maskTitles(message.replace(/\s*\(\s*(\d(?:\.\d)?\s*(?:stars?|\/\s*5))\s*\)/gi, ', $1').replace(/\b(?:finsihed|finshed|finihsed|fnished|finnished)\b/gi, 'finished'), ownedTitles);
  // "review X: loved it, 5 stars. DNF'd? no never": a short question tacked on after the stars is the reader thinking aloud.
  const text = splitRatingList(masked.replace(/^(\s*(?:please\s+)?review\b.*?\b[1-5]\s*(?:stars?|\/\s*5)\b)[.!]?\s+[^.]{0,40}\?.*$/i, '$1'));
  const clauses = splitClauses(text);
  const out: AIIntent[] = [];
  let lastCreatedShelf: string | undefined;
  for (const clause of clauses) {
    const noteThat = clause.match(NOTE_THAT);
    if (noteThat) {
      const book = [...out].reverse().flatMap((i) => i.targets).find((t) => t.type === IntentTargetType.Book);
      out.push(intent(BookIntent.AddNote, [bookT(book?.name ?? 'it')], [{ type: IntentParameterType.Text, value: noteThat[1]!.trim() }]));
      continue;
    }
    const addToIt = clause.match(ADD_TO_IT);
    if (addToIt && lastCreatedShelf) {
      out.push(intent(BookIntent.OrganizeShelf, [shelfT(lastCreatedShelf), bookT(clean(addToIt[1]!))]));
      continue;
    }
    if (out.length > 0 && JUST_A_REASON.test(clean(clause))) continue;
    const parsed = parseCommand(clause, ownedTitles, shelfNames);
    if (!parsed) {
      if (out.length === 0 && clauses.length > 1 && OPINION.test(clean(clause))) continue;
      return undefined;
    }
    // "rate it 4 stars" after "finished circe": "it" is the book the clause before it named.
    const lastBook = [...out].reverse().flatMap((i) => i.targets).find((t) => t.type === IntentTargetType.Book && !PRONOUN_BOOK.test(t.name))?.name;
    if (lastBook) {
      for (const i of parsed) i.targets = i.targets.map((t) => (t.type === IntentTargetType.Book && PRONOUN_BOOK.test(t.name) ? { ...t, name: lastBook } : t));
    }
    out.push(...parsed);
    const created = parsed.find((i) => i.type === BookIntent.CreateShelf);
    if (created) lastCreatedShelf = created.targets.find((t) => t.type === IntentTargetType.Collection)?.name;
  }
  // "rate dune 2 stars, favourite it": one rating of the book, with the favourite on it.
  for (let a = 0; a < out.length; a++) {
    for (let b = out.length - 1; b > a; b--) {
      const x = out[a]!;
      const y = out[b]!;
      if (x.type === BookIntent.RateBook && y.type === BookIntent.RateBook && x.targets[0]?.name.toLowerCase() === y.targets[0]?.name.toLowerCase()) {
        x.parameters.push(...y.parameters.filter((p) => !x.parameters.some((q) => q.type === p.type)));
        out.splice(b, 1);
      }
    }
  }
  for (const i of out) {
    i.targets = i.targets.map((t) => ({ ...t, name: restore(t.name) }));
    i.parameters = i.parameters.map((p) => (typeof p.value === 'string' ? { ...p, value: restore(p.value) } : p));
  }
  return out.length ? out : undefined;
}
