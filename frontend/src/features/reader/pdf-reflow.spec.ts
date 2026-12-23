import { test, expect } from '@playwright/test';
import { unwrapLines } from './pdf-reflow';

const wrapped = [
  '‘What do you mean, not enough rooms?’ I',
  'said to Arijit Banerjee, the lobby manager of the Goa',
  'Marriott.',
  '‘See, what I am trying to explain is. . .’ Arijit',
  'began in his modulated, courteous voice when',
  'mom cut him off.',
  '‘No, ma’am.’',
].join('\n');

test('lines the page broke are rejoined; a new speaker still starts a line', () => {
  expect(unwrapLines(wrapped).split('\n')).toEqual([
    '‘What do you mean, not enough rooms?’ I said to Arijit Banerjee, the lobby manager of the Goa Marriott.',
    '‘See, what I am trying to explain is. . .’ Arijit began in his modulated, courteous voice when mom cut him off.',
    '‘No, ma’am.’',
  ]);
});

test('the text keeps its length, so saved highlights and places still fit', () => {
  expect(unwrapLines(wrapped)).toHaveLength(wrapped.length);
});

test('blank lines between paragraphs stay', () => {
  expect(unwrapLines('One line of a paragraph that runs on\nto here.\n\nAnother.')).toBe('One line of a paragraph that runs on to here.\n\nAnother.');
});
