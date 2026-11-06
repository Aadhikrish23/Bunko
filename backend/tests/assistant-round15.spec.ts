import { test, expect } from '@playwright/test';
import { asksToLogSession, chapterSummaryAsk, splitCommandAndQuestion } from '../src/modules/assistant/domains/books/conversation/bookTalk';
import { ownedCopyOf } from '../src/modules/assistant/domains/books/actions/libraryTools';
import { findChapterByName } from '../src/modules/ai/chapter-summary.service';

// Black-box round 15: what the assistant got wrong, as pure pieces.

const unit = (label: string, text = 'text') => ({ structuralId: label, label, order: 0, pageNumber: null, textAnchors: [], text });

test.describe('chapter asks', () => {
  test('by name, by number, and "this chapter"', () => {
    expect(chapterSummaryAsk('summarise the chapter A Ledger in Salt from the lantern keeper')).toEqual({ name: 'A Ledger in Salt' });
    expect(chapterSummaryAsk('summarize the chapter "Forty-Two" of piranesi')).toEqual({ name: 'Forty-Two' });
    expect(chapterSummaryAsk('summarize chapter 2 of the lantern keeper')).toEqual({ chapter: 2 });
    expect(chapterSummaryAsk('what happens in this chapter?')).toEqual({ current: true });
    expect(chapterSummaryAsk('give me a recap of the chapter i am on')).toEqual({ current: true });
    expect(chapterSummaryAsk('summarize this book')).toBeUndefined();
  });

  test('a chapter is found by its title, whole or in part, never by chance', () => {
    const units = [unit('Cover', ''), unit('A Ledger in Salt'), unit('Forty-Two'), unit('The Last Lantern')];
    expect(findChapterByName(units, 'a ledger in salt')?.label).toBe('A Ledger in Salt');
    expect(findChapterByName(units, 'forty two')?.label).toBe('Forty-Two');
    expect(findChapterByName(units, 'last lantern')?.label).toBe('The Last Lantern');
    expect(findChapterByName(units, 'the sea')).toBeUndefined();
    expect(findChapterByName(units, 'ab')).toBeUndefined();
  });
});

test.describe('compound messages', () => {
  test('a command and a question are split; two commands or a plain question are not', () => {
    expect(splitCommandAndQuestion('add the hobbit to my tbr and tell me what its about')).toEqual({
      command: 'add the hobbit to my tbr',
      question: 'tell me what its about',
    });
    expect(splitCommandAndQuestion('rate circe 4, and what is it about?')?.command).toBe('rate circe 4');
    expect(splitCommandAndQuestion('add dune and circe to my tbr')).toBeNull();
    expect(splitCommandAndQuestion('what is dune about')).toBeNull();
    expect(splitCommandAndQuestion('tell me about dune and who wrote it')).toBeNull();
  });
});

test.describe('logging a session by chat', () => {
  test('is recognised so it is not mistaken for a status change', () => {
    expect(asksToLogSession('read dune for 20 mins yesterday, p 140 to 160')).toBe(true);
    expect(asksToLogSession('i spent 2 hours reading circe')).toBe(true);
    expect(asksToLogSession('finished dune')).toBe(false);
    expect(asksToLogSession('how many minutes did i read this week?')).toBe(false);
  });
});

test.describe('already owned', () => {
  const owned = [{ title: 'The Left Hand of Darkness' }, { title: 'Dune Messiah' }, { title: 'Klara and the Sun' }, { title: 'Piranesi' }];
  test('a typo or a missing article is the same book; a longer or different title is not', () => {
    expect(ownedCopyOf('left hand of darknes', owned)?.title).toBe('The Left Hand of Darkness');
    expect(ownedCopyOf('klara and sun', owned)?.title).toBe('Klara and the Sun');
    expect(ownedCopyOf('piranesy', owned)?.title).toBe('Piranesi');
    expect(ownedCopyOf('dune', owned)).toBeUndefined();
    expect(ownedCopyOf('the name of the wind', owned)).toBeUndefined();
  });
});

import { isBookTalk } from '../src/modules/assistant/domains/books/conversation/bookTalk';
import { parseCommands } from '../src/modules/assistant/domains/books/conversation/quickCommands';
import { normalizeSlang } from '../src/modules/assistant/domains/books/conversation/normalize';
import { matchShelf } from '../src/modules/assistant/domains/books/text/match';
import { nearTypoOf } from '../src/modules/assistant/domains/books/actions/libraryTools';
import { titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
test.describe('shelves with status-like names, and several commands in one message (round 16)', () => {
  const titles = ['Piranesi', 'The Hobbit', 'Circe', 'Dune'];
  const shelves = ['Winter tbr', 'Comfort Reads'];
  const summary = (message: string) =>
    parseCommands(message, titles, shelves)?.map((i) => [i.type, ...i.targets.map((t) => t.name)].join(':'));

  test('"winter tbr" is a shelf, not a status, and stays "winter tbr" when shorthand is spelled out elsewhere', () => {
    expect(summary('put piranesi on winter tbr')).toEqual(['OrganizeShelf:Winter tbr:piranesi']);
    expect(summary('please put piranesi on winter tbr')).toEqual(['OrganizeShelf:Winter tbr:piranesi']);
    expect(summary('add piranesi to my Winter tbr shelf')).toEqual(['OrganizeShelf:Winter tbr:piranesi']);
    expect(summary('put piranesi on my want to read list')).toEqual(['SetStatus:piranesi']);
    expect(normalizeSlang('add piranesi to my Winter tbr shelf', new Set(['winter', 'tbr']))).toBe('add piranesi to my Winter tbr shelf');
    expect(normalizeSlang('add piranesi to my tbr')).toBe('add piranesi to my want to read list');
  });

  test('both halves of "dnf the hobbit and started circe", and both books of "finished dune and circe"', () => {
    expect(summary('dnf the hobbit and started circe')).toEqual(['SetStatus:the hobbit', 'SetStatus:circe']);
    expect(summary('finished dune and circe')).toEqual(['SetStatus:dune', 'SetStatus:circe']);
  });
});

test.describe('round 17: short shelf names, near-typos, who\'s the author', () => {
  const shelves = [{ name: 'Comfort Reads' }, { name: 'Sci-Fi' }, { name: 'Summer tbr' }, { name: 'Winter tbr' }];
  test('a short shelf name finds the one shelf it is short for, and never guesses between two', () => {
    expect(matchShelf('comfort', shelves)?.name).toBe('Comfort Reads');
    expect(matchShelf('scifi', shelves)?.name).toBe('Sci-Fi');
    expect(matchShelf('summer', shelves)?.name).toBe('Summer tbr');
    expect(matchShelf('tbr', shelves)).toBeUndefined();
    expect(matchShelf('rainy day', shelves)).toBeUndefined();
  });

  test('a title one letter off a held book is that book; a different book is not', () => {
    const owned = [{ title: 'Dune' }, { title: 'Circe' }, { title: 'Piranesi' }];
    expect(nearTypoOf('dunne', owned)?.title).toBe('Dune');
    expect(nearTypoOf('dune', owned)).toBeUndefined();
    expect(nearTypoOf('the hobbit', owned)).toBeUndefined();
    expect(nearTypoOf('abc', owned)).toBeUndefined();
  });

  test('typos of "summarize" are fixed, and a book asked about after "who\'s the author of" is found', () => {
    expect(normalizeSlang('sumarize this chapter pls')).toBe('summarize this chapter please');
    expect(normalizeSlang('sumary of chapter 3')).toBe('summary of chapter 3');
    expect(titlesAsked("whos the author of the way of kings and when did it come out")).toEqual(['the way of kings']);
    expect(titlesAsked('who wrote the way of kings')).toEqual(['the way of kings']);
    expect(titlesAsked('who is it')).toEqual([]);
  });
});

test.describe('what is it about', () => {
  test('"tell me what X is about" is a question about the book', () => {
    expect(isBookTalk('tell me what the hobbit is about')).toBe(true);
    expect(isBookTalk('what is the hobbit about')).toBe(true);
    expect(isBookTalk('tell me what its about')).toBe(true);
    expect(isBookTalk('what am i reading')).toBe(false);
  });
});

import { UNDO_ASK } from '../src/modules/assistant/domains/books/pipeline/undo';
import { handlePending } from '../src/modules/assistant/pipeline/PendingStage';
import pendingConfirmations from '../src/modules/assistant/conversation/PendingConfirmationStore';

test.describe('round 18: compound notes, ok + a command, undo with a reason, "summarizing"', () => {
  const titles = ['Kindred', 'The Fifth Season', 'Piranesi'];

  test('"gave X 4 stars and make a note that ..." rates and notes the same book', () => {
    const intents = parseCommands(normalizeSlang("gave kindred 4 stars and make a note that dana's first trip back is brutal"), titles, []);
    expect(intents?.map((i) => i.type)).toEqual(['RateBook', 'AddNote']);
    expect(intents?.[1]?.targets[0]?.name.toLowerCase()).toBe('kindred');
  });

  test('a note and a "dnf-ing" in one message are both done', () => {
    const intents = parseCommands(normalizeSlang("ok add a note to kindred: dana's first trip back is brutal. and also im dnf'ing the fifth season, not for me"), titles, []);
    expect(intents?.map((i) => i.type)).toEqual(['AddNote', 'SetStatus']);
  });

  test('"undo that, i haven\'t finished it" is an undo; "undo that. rate dune 4" is not', () => {
    expect(UNDO_ASK.test("wait undo that, i havent actually finished it")).toBe(true);
    expect(UNDO_ASK.test('undo')).toBe(true);
    expect(UNDO_ASK.test('undo that. rate dune 4')).toBe(false);
  });

  test('"ok" in front of a command of its own does not confirm the pending offer', async () => {
    pendingConfirmations.put('u-r18', { run: async () => 'marked', label: 'Kindred' });
    const outcome = await handlePending('u-r18', "ok add a note to kindred: it's brutal");
    expect(outcome.kind).toBe('none');
  });

  test('"try summarizing chapter 2 of X again" is a chapter ask', () => {
    expect(chapterSummaryAsk('ok turned it on, try summarizing chapter 2 of the lantern keeper again pls, nothing past it')).toEqual({ chapter: 2 });
  });
});

test.describe('round 19: "it" after a clause, new shelf with books, favourites, reasons', () => {
  const titles = ['Circe', 'The Hobbit', 'Klara and the Sun', 'The Monsoon Letters Zine', 'Piranesi'];
  const run = (m: string, shelves: string[] = []) => parseCommands(normalizeSlang(m), titles, shelves);

  test('"rate it ... and note that ..." after "finished X" is about X', () => {
    const intents = run('finsihed circe, rate it 4 stars and note that the ending made me cry');
    expect(intents?.map((i) => i.type)).toEqual(['SetStatus', 'RateBook', 'AddNote']);
    expect(intents?.every((i) => i.targets[0]?.name.toLowerCase() === 'circe')).toBe(true);
  });

  test('books onto a brand-new shelf: the shelf is made, then each book goes on it, and a reason is ignored', () => {
    const intents = run("put the hobit and klara on a new shelf called book club, then mark klara as dnf'd bc it was too slow");
    expect(intents?.map((i) => i.type)).toEqual(['CreateShelf', 'OrganizeShelf', 'OrganizeShelf', 'SetStatus']);
  });

  test('"favourite it" is a favourite on the book just named, not a comment or a book called it', () => {
    const intents = run('just finished the hobbit! 5 stars, favourite it, and move it back to comfort reads', ['Comfort Reads']);
    expect(intents?.map((i) => i.type)).toEqual(['SetStatus', 'RateBook', 'OrganizeShelf']);
    expect(intents?.[2]?.targets.map((t) => t.name)).toContain('the hobbit');
  });

  test('"get rid of X, dont need it" removes X', () => {
    const intents = run('can you get rid of the monsoon letters zine, dont need it');
    expect(intents?.map((i) => i.type)).toEqual(['RemoveBook']);
    expect(intents?.[0]?.targets[0]?.name).toBe('the monsoon letters zine');
  });

  test('undo with "all that" and a reason; a trilogy question is book talk', () => {
    expect(UNDO_ASK.test('undo all that, you added a random book i never mentioned')).toBe(true);
    expect(isBookTalk('is the fifth season by jemisin the first book of a trilogy?')).toBe(true);
  });
});

test.describe('round 21: favourite with the rating, "mark it dnf", "its a dnf", longer undo reasons', () => {
  const titles = ['Circe', 'Klara and the Sun', 'A Wizard of Earthsea'];
  const run = (m: string, shelves: string[] = []) => parseCommands(normalizeSlang(m), titles, shelves);

  test('"5 stars, favourite it" is one rating that is also a favourite', () => {
    const intents = run('just finsihed circe! 5 stars, favourite it');
    expect(intents?.map((i) => i.type)).toEqual(['SetStatus', 'RateBook']);
    expect(intents?.[1]?.parameters.map((p) => p.value)).toEqual([5, true]);
  });

  test('"move X to <shelf> and mark it dnf" and "put X on the <shelf> shelf, and its a dnf" do both parts', () => {
    const a = run('finished a wizard of earthsea, loved it, 5 stars. also move klara and the sun to rainy sunday and mark it dnf', ['Rainy Sunday']);
    expect(a?.map((i) => i.type)).toEqual(['SetStatus', 'RateBook', 'OrganizeShelf', 'SetStatus']);
    const b = run('no, i meant put klara and the sun onto the rainy sunday shelf, and its a dnf', ['Rainy Sunday']);
    expect(b?.map((i) => i.type)).toEqual(['OrganizeShelf', 'SetStatus']);
    expect(b?.[1]?.targets[0]?.name).toBe('Klara and the Sun');
  });

  test('undo with a reason of any kind is an undo; undo followed by a command is not', () => {
    expect(UNDO_ASK.test('undo that, dune was fine where it was')).toBe(true);
    expect(UNDO_ASK.test('hm undo that last bit please, klara isnt a dnf i just paused')).toBe(true);
    expect(UNDO_ASK.test('undo that. rate dune 4')).toBe(false);
    expect(UNDO_ASK.test('undo')).toBe(true);
  });
});

import { undoFacets } from '../src/modules/assistant/domains/books/pipeline/undo';

test.describe('round 22: compound requests, favourites in a rating clause, partial undo', () => {
  const titles = ['Circe', 'Klara and the Sun', 'The Lantern Keeper of Aldmere', 'The Dispossessed'];
  const run = (m: string) => parseCommands(normalizeSlang(m), titles, ['To Savour']);

  test('finished + move to a shelf + mark dnf, with or without a polite lead-in', () => {
    const a = run('ok so i finished circe, and can you move klara to the To Savour shelf, and mark lantern keeper as dnf');
    expect(a?.map((i) => i.type)).toEqual(['SetStatus', 'OrganizeShelf', 'SetStatus']);
    expect(a?.[2]?.targets[0]?.name).toBe('lantern keeper');
    const b = run('finished circe and move klara to to savour and mark lantern keeper dnf');
    expect(b?.map((i) => i.type)).toEqual(['SetStatus', 'OrganizeShelf', 'SetStatus']);
  });

  test('"rate X 2 stars, favourite it" is a favourite, not a review', () => {
    const intents = run('rate circe 2 stars, favourite it, and put it on the To Savour shelf');
    expect(intents?.[0]?.parameters.map((p) => p.value)).toEqual([2, true]);
  });

  test('removal ignores a trailing reason', () => {
    expect(run('get rid of the dispossessed, i bounced off it')?.[0]?.targets[0]?.name).toBe('the dispossessed');
  });

  test('undo can keep or target one part of the change', () => {
    expect([...(undoFacets('undo that, i only wanted the shelf part, the rating was a mistake') ?? [])].sort()).toEqual(['note', 'rating', 'status']);
    expect([...(undoFacets('undo just the rating') ?? [])]).toEqual(['rating']);
    expect(undoFacets('undo that')).toBeNull();
  });
});

test.describe('round 23: commands joined by commas, one rating with its favourite', () => {
  const titles = ['The Name of the Wind', 'Piranesi', 'Dune'];
  const run = (m: string) => parseCommands(normalizeSlang(m), titles, ['Comfort Reads']);

  test('"finished X, move Y to <shelf> and mark Z dnf" does all three', () => {
    const intents = run('finsihed the lantern keeper, move name of the wind to comfort reads and mark piranesi dnf');
    expect(intents?.map((i) => i.type)).toEqual(['SetStatus', 'OrganizeShelf', 'SetStatus']);
  });

  test('"rate X 2 stars, favourite it, and put it on <shelf>" is one rating with the favourite', () => {
    const intents = run('rate dune 2 stars, favourite it, and put it on comfort reads');
    expect(intents?.map((i) => i.type)).toEqual(['RateBook', 'OrganizeShelf']);
    expect(intents?.[0]?.parameters.map((p) => p.value)).toEqual([2, true]);
  });
});

import { scopeOfBooks, UNDO_SCOPED } from '../src/modules/assistant/domains/books/pipeline/undo';

test.describe('round 25: undo scoped to one book', () => {
  const snap = {
    at: Date.now(),
    libraryIds: [],
    shelfIds: [],
    books: [
      { workId: 'c', title: 'Circe' },
      { workId: 'l', title: 'The Left Hand of Darkness' },
      { workId: 'k', title: 'Klara and the Sun' },
    ],
  } as never;

  test('the phrasings are recognised as undo', () => {
    for (const m of ['oops undo just the left hand one, it should stay on sci-fi', 'undo only the circe part', 'undo that but keep klara on it', 'undo the last thing for the left hand of darkness']) {
      expect(UNDO_SCOPED.test(m) || UNDO_ASK.test(m)).toBe(true);
    }
  });

  test('which book is meant', () => {
    expect([...(scopeOfBooks('oops undo just the left hand one, it should stay on sci-fi', snap).onlyIds ?? [])]).toEqual(['l']);
    expect([...(scopeOfBooks('undo only the circe part', snap).onlyIds ?? [])]).toEqual(['c']);
    expect([...scopeOfBooks('undo that but keep klara on it', snap).keepIds]).toEqual(['k']);
    expect([...(scopeOfBooks('undo the last thing for the left hand of darkness, i changed my mind', snap).onlyIds ?? [])]).toEqual(['l']);
    expect(scopeOfBooks('undo that', snap).onlyIds).toBeNull();
  });
});
