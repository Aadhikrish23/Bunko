import { test, expect } from '@playwright/test';
import { mentions, namedTitles, titleScore, matchShelf, mainTitle } from '../src/modules/assistant/domains/books/text/match';
import { toStatus } from '../src/modules/assistant/domains/books/data/status';
import { dropPointerLead, normalizeSlang, resolveOrdinals } from '../src/modules/assistant/domains/books/conversation/normalize';
import { parseCommands, splitBookList } from '../src/modules/assistant/domains/books/conversation/quickCommands';
import { statedScore, wasAskedFor } from '../src/modules/assistant/domains/books/pipeline/patterns';
import { toStars } from '../src/modules/assistant/domains/books/actions/reviewTools';
import { UNDO_ASK } from '../src/modules/assistant/domains/books/pipeline/undo';
import { tidyReply } from '../src/modules/assistant/domains/books/pipeline/replies';
import { titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
import { chapterSummaryAsk, isBookTalk, tasteSummary } from '../src/modules/assistant/domains/books/conversation/bookTalk';
import { findChapter } from '../src/modules/ai/chapter-summary.service';

// T-103: the books pack's pure pieces. No server or database.

test.describe('title matching', () => {
  test('exact, subtitle-free, word subset, and typos all match', () => {
    expect(titleScore('Project Hail Mary', 'Project Hail Mary: A Novel')).toBeGreaterThanOrEqual(97);
    expect(titleScore('hail mary', 'Project Hail Mary')).toBeGreaterThanOrEqual(80);
    expect(titleScore('projcet hail mary', 'Project Hail Mary')).toBeGreaterThanOrEqual(80);
    expect(titleScore('the hobbit', 'Hobbit')).toBeGreaterThanOrEqual(97);
    expect(titleScore('dune', 'Circe')).toBeLessThan(75);
  });

  test('works for titles outside the Latin alphabet', () => {
    expect(titleScore('பொன்னியின் செல்வன்', 'பொன்னியின் செல்வன்')).toBe(100);
    expect(titleScore('ノルウェイの森', 'ノルウェイの森 上')).toBeGreaterThanOrEqual(70);
  });

  test('mentions finds titles inside a message, misspelt or not', () => {
    expect(mentions('just finished projetc hail mary last night', 'Project Hail Mary')).toBe(true);
    expect(mentions('rate it 4', 'It')).toBe(false);
    expect(namedTitles('loved dune messiah more than dune', ['Dune', 'Dune Messiah'])).toEqual(['Dune Messiah', 'Dune']);
  });

  test('mentions recognises a shortened opening-words reference (R8-03)', () => {
    // "have I rated harry potter?" should resolve to the actual book, not
    // silently fail and fall back to whatever the conversation last discussed.
    expect(mentions('what do you think of harry potter have i rated it', 'Harry Potter and the Chamber of Secrets')).toBe(true);
    expect(namedTitles('have i rated harry potter', ['Harry Potter and the Chamber of Secrets', 'The Fifth Season'])).toEqual([
      'Harry Potter and the Chamber of Secrets',
    ]);
    // Too short/generic an opening shouldn't false-positive on an unrelated title.
    expect(mentions('a good book about potatoes', 'Project Hail Mary')).toBe(false);
  });

  test('mentions recognises a mid-title reference, not just the opening (R8-04)', () => {
    // "did I rate the chamber of secrets book?" names a specific part of
    // the title, not its opening words.
    expect(mentions('did i rate the chamber of secrets book', 'Harry Potter and the Chamber of Secrets')).toBe(true);
    // Short, common words alone ("the", "of") must not false-positive.
    expect(mentions('what is the meaning of life', 'Harry Potter and the Chamber of Secrets')).toBe(false);
  });

  test('mainTitle drops subtitles and series markers', () => {
    expect(mainTitle('Dune (Dune Chronicles #1)')).toBe('Dune');
    expect(mainTitle('Sapiens: A Brief History of Humankind')).toBe('Sapiens');
  });

  test('shelf names match without the word "shelf" or exact spelling', () => {
    const shelves = [{ name: 'Sci-Fi' }, { name: 'Comfort Reads' }];
    expect(matchShelf('scifi shelf', shelves)?.name).toBe('Sci-Fi');
    expect(matchShelf('comfort read', shelves)?.name).toBe('Comfort Reads');
    expect(matchShelf('horror', shelves)).toBeUndefined();
  });
});

test.describe('reader words', () => {
  test('statuses from slang', () => {
    expect(toStatus('TBR')).toBe('WANT_TO_READ');
    expect(toStatus("DNF'd")).toBe('DID_NOT_FINISH');
    expect(toStatus('gave up')).toBe('DID_NOT_FINISH');
    expect(toStatus('finished')).toBe('FINISHED');
    expect(toStatus('currently reading')).toBe('READING');
    expect(toStatus('paused')).toBeUndefined();
  });

  test('typos and shorthand are fixed before anything reads the message', () => {
    expect(normalizeSlang('finsihed dune, add it to my tbr pls')).toBe('finished dune, add it to my want to read list please');
  });

  test('"the second one" after a list names that book', () => {
    const last = { user: 'what next?', assistant: "I'd start with:\n- Piranesi by Susanna Clarke: you loved it.\n- Circe: waiting." };
    expect(resolveOrdinals('add the second one to my shelf', last)).toBe('add Circe to my shelf');
  });

  test('scores and whole stars', () => {
    expect(statedScore('finished it, 9/10')).toEqual({ value: 9, scale: 10 });
    expect(statedScore('five stars')).toEqual({ value: 5, scale: 5 });
    expect(toStars(4)).toBe(4);
    expect(toStars(8, 10)).toBe(4);
    expect(toStars(4.5)).toBeUndefined();
    expect(toStars(9)).toBeUndefined(); // 9/10 = 4.5 stars: asked, not rounded
  });

  test('changes are only made when the message asks for them', () => {
    expect(wasAskedFor('RemoveBook', 'gave up on dune')).toBe(false);
    expect(wasAskedFor('RemoveBook', 'remove dune from my library')).toBe(true);
    expect(wasAskedFor('SetStatus', 'add a note to dune: the spice')).toBe(false);
  });
});

test.describe('plain commands', () => {
  test('one clause each, in order', () => {
    const intents = parseCommands('started piranesi and rate dune 4')!;
    expect(intents.map((i) => i.type)).toEqual(['SetStatus', 'RateBook']);
  });

  test('"put X as currently reading" is a status for X, named in full (round 35)', () => {
    const intents = parseCommands('put project hail mary as currently reading')!;
    expect(intents).toHaveLength(1);
    expect(intents[0]!.type).toBe('SetStatus');
    expect(intents[0]!.targets[0]!.name).toBe('project hail mary');
    expect(intents[0]!.parameters[0]!.value).toBe('READING');
  });

  test('"reading" after the verb is filler, not part of the title (R5-05)', () => {
    expect(parseCommands('i started reading circe')![0]!.targets[0]!.name).toBe('circe');
    expect(parseCommands('finished reading piranesi')![0]!.targets[0]!.name).toBe('piranesi');
    // A bare "reading" is still itself a verb, as before.
    expect(parseCommands('reading dune')![0]!.targets[0]!.name).toBe('dune');
  });

  test('book lists split into owned books only, never inside a title', () => {
    expect(splitBookList('dune and circe', ['Dune', 'Circe'])).toEqual(['dune', 'circe']);
    // Not known books: "and" may belong to a title, so it stays whole for the model.
    expect(splitBookList('dune and circe')).toEqual(['dune and circe']);
    expect(splitBookList('dune, pride and prejudice and circe', ['Pride and Prejudice', 'Dune', 'Circe'])).toEqual(['dune', 'pride and prejudice', 'circe']);
    expect(splitBookList('pride and prejudice', ['Pride and Prejudice'])).toEqual(['pride and prejudice']);
  });

  test('a status with a score keeps the comment as the review; a comma ends the title', () => {
    const [status, rate] = parseCommands('finished piranesi, 5 stars, the house was unforgettable')!;
    expect(status!.targets[0]!.name).toBe('piranesi');
    expect(rate!.parameters).toEqual([
      { type: 'Rating', value: 5 },
      { type: 'Text', value: 'the house was unforgettable' },
    ]);
    expect(parseCommands('finished circe, loved it')![0]!.targets[0]!.name).toBe('circe');
  });

  test('words between the title and a score go to the review, not the title (R11-03)', () => {
    const [status, rate] = parseCommands('finished klara and the sun yesterday, loved it, 4 stars', ['Klara and the Sun'])!;
    expect(status!.targets[0]!.name).toBe('Klara and the Sun');
    expect(rate!.parameters).toEqual([
      { type: 'Rating', value: 4 },
      { type: 'Text', value: 'loved it' },
    ]);
  });

  test('"back" after the title in a shelf command is filler (R11-03)', () => {
    const [onShelf] = parseCommands('put dune back on my sci-fi shelf', ['Dune'], ['Sci-fi & Speculative'])!;
    expect(onShelf!.targets.find((t) => t.type === 'Book')!.name).toBe('dune');
    const [bare] = parseCommands('put dune back on sci-fi', ['Dune'], ['Sci-fi & Speculative'])!;
    expect(bare!.targets.find((t) => t.type === 'Book')!.name).toBe('dune');
  });

  test('titles with commas survive clause splitting; filler words are ignored (R1-03)', () => {
    const owned = ['Tomorrow, and Tomorrow, and Tomorrow', 'Circe'];
    const [started] = parseCommands('I started Tomorrow, and Tomorrow, and Tomorrow', owned)!;
    expect(started!.targets[0]!.name).toBe('Tomorrow, and Tomorrow, and Tomorrow');
    const two = parseCommands("ok i started tomorrow and tomorrow and tomorrow. and dnf circe tbh, couldnt get into it", owned)!;
    expect(two.map((i) => [i.type, i.targets[0]!.name])).toEqual([
      ['SetStatus', 'Tomorrow, and Tomorrow, and Tomorrow'],
      ['SetStatus', 'Circe'],
    ]);
    expect(parseCommands('rate it 5 stars actually', owned)![0]!.parameters).toEqual([{ type: 'Rating', value: 5 }]);
    expect(parseCommands('and add it to my comfort reads shelf', owned)![0]!.type).toBe('OrganizeShelf');
  });

  test('a typo in an owned title still matches it (R1-04)', () => {
    expect(titleScore('tomorow and tomorrow', 'Tomorrow, and Tomorrow, and Tomorrow')).toBeGreaterThanOrEqual(80);
    expect(titleScore('tomorrow', 'Tomorrow, and Tomorrow, and Tomorrow')).toBeGreaterThanOrEqual(80);
    // R2-03: a title's first word names the book.
    expect(titleScore('klara', 'Klara and the Sun')).toBeGreaterThanOrEqual(80);
    expect(titleScore('klar', 'Klara and the Sun')).toBeLessThan(80);
  });

  test('anything that is not a plain command goes to the model', () => {
    expect(parseCommands('what do you think of dune?')).toBeUndefined();
    expect(parseCommands('I loved that one so much')).toBeUndefined();
  });

  // R2-19: the shelf without the word "shelf", a status that looks like a place, and "it".
  test('shelves named without the word "shelf"', () => {
    const owned = ['Circe', 'Piranesi', 'A Guide to the Galaxy'];
    const shelves = ['Comfort Reads'];
    const shape = (m: string) => parseCommands(m, owned, shelves)?.map((i) => [i.type, i.targets.map((t) => t.name), i.parameters.map((p) => p.value)]);
    expect(shape('put circe on comfort reads')).toEqual([['OrganizeShelf', ['Comfort Reads', 'circe'], []]]);
    expect(shape('add circe to comfort reads')).toEqual([['OrganizeShelf', ['Comfort Reads', 'circe'], []]]);
    expect(shape('add circe to book club')).toEqual([['OrganizeShelf', ['book club', 'circe'], []]]);
    expect(shape('finished circe, 4 stars and put it on comfort reads')).toEqual([
      ['SetStatus', ['circe'], ['FINISHED']],
      ['RateBook', ['circe'], [4]],
      ['OrganizeShelf', ['Comfort Reads', 'circe'], []],
    ]);
    expect(shape('put piranesi on hold')).toEqual([['SetStatus', ['piranesi'], ['on hold']]]);
    expect(shape('add a guide to the galaxy')).toEqual([['AddBook', ['a guide to the galaxy'], []]]);
    expect(shape('add dune to my library')).toEqual([['AddBook', ['dune'], []]]);
  });

  test('"make a shelf called X and add BOOK to it" resolves the pronoun to the shelf just created (R10-01)', () => {
    const owned = ['Klara and the Sun', 'Circe'];
    const shape = (m: string) => parseCommands(m, owned, [])?.map((i) => [i.type, i.targets.map((t) => t.name), i.parameters.map((p) => p.value)]);
    // "to it" has no literal "...shelf" ending (the pattern every other
    // organize-shelf clause relies on), and the title itself contains
    // "and" -- the exact combination that silently dropped the
    // OrganizeShelf intent entirely before this fix.
    expect(shape('make a shelf called gamma shelf and add klara and the sun to it')).toEqual([
      ['CreateShelf', ['gamma shelf'], []],
      ['OrganizeShelf', ['gamma shelf', 'Klara and the Sun'], []],
    ]);
    expect(shape('make a shelf called favorites and add circe to it')).toEqual([
      ['CreateShelf', ['favorites'], []],
      ['OrganizeShelf', ['favorites', 'circe'], []],
    ]);
  });

  test('undo with the words people actually use', () => {
    for (const m of ['undo', 'actually undo that', 'oops, undo', 'ok undo that please']) expect(UNDO_ASK.test(m)).toBe(true);
    expect(UNDO_ASK.test('undo the rating for dune')).toBe(false);
  });

  test('how far they got is not part of the title (R3-07)', () => {
    const owned = ['Klara and the Sun', 'Circe'];
    const target = (m: string) => parseCommands(m, owned)?.[0]?.targets[0]?.name;
    expect(target("gave up on Klara and the Sun around halfway, it just wasn't for me")).toBe('Klara and the Sun');
    expect(target('dnf circe at page 120')).toBe('circe');
    expect(target('gave up on the overstory halfway through')).toBe('the overstory');
  });

  test('adding then setting a status reads as one step, authors with initials too (R3-11)', () => {
    expect(
      tidyReply("I've added The Left Hand of Darkness by Ursula K. Le Guin to your library as Want to Read. I've marked The Left Hand of Darkness as Reading."),
    ).toBe("I've added The Left Hand of Darkness by Ursula K. Le Guin to your library as Reading.");
  });

  test('with several books each keeps its own status in the reply (round 35)', () => {
    const raw =
      "I've added Dune by Frank Herbert to your library as Want to Read. I've added Circe by Madeline Miller to your library as Want to Read. " +
      "I've added Piranesi by Susanna Clarke to your library as Want to Read. I've added Project Hail Mary by Andy Weir to your library as Want to Read. " +
      "I've marked Dune as Finished. Congratulations on finishing it! I've rated Dune 5 stars. I've marked Circe as Did Not Finish.";
    const out = tidyReply(raw);
    expect(out).toContain("I've added Dune by Frank Herbert to your library as Finished. Congratulations on finishing it!");
    expect(out).toContain("I've added Circe by Madeline Miller to your library as Did Not Finish.");
    expect(out).toContain("I've added Piranesi by Susanna Clarke to your library as Want to Read.");
    expect(out).toContain("I've added Project Hail Mary by Andy Weir to your library as Want to Read.");
    expect(out).toContain("I've rated Dune 5 stars.");
    expect(out).not.toMatch(/I've marked/);
  });
});


// Talking about a book: these three messages once all came back "Nothing in your library matches ...".
test.describe('questions about a book and chapter summaries', () => {
  test('chapter summary asks name the chapter, in digits or words', () => {
    expect(chapterSummaryAsk('give me the summary of Chapter 1 of this book')).toEqual({ chapter: 1 });
    expect(chapterSummaryAsk('give me the summary of Chapter 1 of days at morisaki bookshop')).toEqual({ chapter: 1 });
    expect(chapterSummaryAsk('what happens in the third chapter')).toEqual({ chapter: 3 });
    expect(chapterSummaryAsk('recap ch 12 of dune')).toEqual({ chapter: 12 });
    expect(chapterSummaryAsk('summarize chapter two')).toEqual({ chapter: 2 });
    expect(chapterSummaryAsk('summarize this book')).toBeUndefined();
    expect(chapterSummaryAsk('start chapter 3')).toBeUndefined();
  });

  test('a question about a book is book talk; records and commands are not', () => {
    expect(isBookTalk('tell me about more days at morisaki bookshop')).toBe(true);
    expect(isBookTalk('is dune worth reading?')).toBe(true);
    expect(isBookTalk('who wrote the left hand of darkness')).toBe(false); // the library knows the author
    expect(isBookTalk('what is this book about')).toBe(true);
    expect(isBookTalk('how many books did i finish this year')).toBe(false);
    expect(isBookTalk('what is on my tbr list')).toBe(false);
    expect(isBookTalk('add dune and tell me about it')).toBe(false);
    expect(isBookTalk('rate dune 4')).toBe(false);
  });

  test('finds a chapter by its number, or by position when labels carry no numbers', () => {
    const unit = (label: string, text = 'text') => ({ structuralId: label, label, order: 0, pageNumber: null, textAnchors: [], text });
    const numbered = [unit('Cover', ''), unit('Chapter 1'), unit('Chapter 2'), unit('Chapter 10')];
    expect(findChapter(numbered, 2)?.label).toBe('Chapter 2');
    expect(findChapter(numbered, 1)?.label).toBe('Chapter 1');
    expect(findChapter(numbered, 3)).toBeUndefined();
    const unnumbered = [unit('Cover', ''), unit('The Beginning'), unit('The Fall')];
    expect(findChapter(unnumbered, 2)?.label).toBe('The Fall');
    expect(findChapter([unit('Chapter 1', '')], 1)).toBeUndefined();
  });

  test('taste is built from what was loved and what was given up on', () => {
    const book = (title: string, over: object) => ({
      _id: title, title, authors: ['A'], status: 'FINISHED', shelves: [], rating: null, reviewBody: null, isFavourite: false,
      noteCount: 0, genres: ['Fantasy'], seriesName: null, addedAt: new Date(), finishedAt: null, ...over,
    });
    const taste = tasteSummary([book('Piranesi', { rating: 5 }), book('Dune', { status: 'DID_NOT_FINISH' }), book('Circe', { status: 'READING' })] as never);
    expect(taste).toContain('Loved');
    expect(taste).toContain('Piranesi');
    expect(taste).toContain('Didn’t finish');
    expect(taste).toContain('Reading now');
    expect(tasteSummary([])).toBeUndefined();
  });
});

test.describe('round 26: plain-language commands', () => {
  const owned = ['Piranesi', 'Klara and the Sun', 'Circe', 'Dune'];

  test('one rating per book when several are rated in one message', () => {
    const out = parseCommands('finished piranesi and klara and the sun, gave piranesi 5 stars and klara 3', owned, [])!;
    const ratings = out.filter((i) => i.type === 'RateBook');
    expect(ratings.map((i) => [i.targets[0]!.name, i.parameters[0]!.value])).toEqual([
      ['piranesi', 5],
      ['klara', 3],
    ]);
  });

  test('"start reading" and "actually reading it" set Reading', () => {
    const start = parseCommands('start reading emma', owned, [])!;
    expect(start[0]!.parameters[0]!.value).toBe('READING');
    const now = parseCommands('actually reading Dune now', owned, [])!;
    expect(now[0]!.parameters[0]!.value).toBe('READING');
  });

  test('rating corrections: "make that 4 stars", "klara should be 3 stars not 5"', () => {
    const that = parseCommands('actually make that 4 stars', owned, [])!;
    expect(that[0]!.targets[0]!.name).toBe('that');
    expect(that[0]!.parameters[0]!.value).toBe(4);
    const klara = parseCommands('klara should be 3 stars not 5', owned, [])!;
    expect(klara[0]!.targets[0]!.name).toBe('klara');
    expect(klara[0]!.parameters[0]!.value).toBe(3);
  });

  test('a review without a rating, and a note keep their own words', () => {
    const review = parseCommands('review for circe: gorgeous prose, bit slow in the middle but the ending wrecked me', owned, [])!;
    expect(review[0]!.targets[0]!.name).toBe('circe');
    expect(review[0]!.parameters[0]!.value).toBe('gorgeous prose, bit slow in the middle but the ending wrecked me');
    const note = parseCommands('note on dune: lost in the politics already', owned, [])!;
    expect(note[0]!.parameters[0]!.value).toBe('lost in the politics already');
  });

  test('a remark before "put a note that ..." is not a blocker', () => {
    const out = parseCommands("its a bit dense tbh, put a note that i'm lost in the politics", owned, [])!;
    expect(out[0]!.parameters[0]!.value).toBe("i'm lost in the politics");
    expect(out[0]!.targets[0]!.name).toBe('it');
  });
});

test.describe('a title typed after "this book:" is the book asked about', () => {
  test('the pointer words are dropped so the title is read', () => {
    expect(dropPointerLead('tell me about this book:\nveenaiyadi nee enakku by sashi murali')).toBe('tell me about veenaiyadi nee enakku by sashi murali');
    expect(dropPointerLead('tell me more about this book : por thozhil pazhagu')).toBe('tell me more about por thozhil pazhagu');
    expect(dropPointerLead('give me more info about this book:\nபோர்த் தொழில் பழகு')).toBe('give me more info about போர்த் தொழில் பழகு');
    expect(dropPointerLead('tell me about this book')).toBe('tell me about this book');
  });

  test('"more info about X" asks about X', () => {
    expect(isBookTalk('give me more info about por thozhil pazhagu')).toBe(true);
    expect(titlesAsked('give me more info about por thozhil pazhagu')).toEqual(['por thozhil pazhagu']);
  });
});
