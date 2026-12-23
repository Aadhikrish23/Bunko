import { test, expect } from '@playwright/test';
import { titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
import { discussedBook } from '../src/modules/assistant/domains/books/conversation/discussed';

// Owner report, 2026-12-22: asking about books they don't own, then "that book".

const FIRST = 'tell me about percy jackson books is it good to read?';
const turn = (user: string, assistant = '') => ({ user, assistant });

test('a series question names the series, not the whole sentence', () => {
  expect(titlesAsked(FIRST)).toEqual(['percy jackson']);
  expect(titlesAsked('tell me about the mistborn series')).toEqual(['the mistborn']);
  expect(titlesAsked('what are the dune books about')).toEqual(['the dune']);
});

test('"that book" is the book last asked about, owned or not', () => {
  expect(discussedBook([turn(FIRST, 'One Indian Girl may feel different.')], ['One Indian Girl'])).toBe('percy jackson');
  expect(discussedBook([turn(FIRST), turn('what was that book is about')], ['One Indian Girl'])).toBe('percy jackson');
});

test('a turn about something else ends the trail', () => {
  expect(discussedBook([turn(FIRST), turn('what should i read next', 'Try Circe.')], ['Circe'])).toBeNull();
  expect(discussedBook([], [])).toBeNull();
});
