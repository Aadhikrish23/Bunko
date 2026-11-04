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
