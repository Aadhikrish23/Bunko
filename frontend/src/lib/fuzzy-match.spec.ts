import { expect, test } from '@playwright/test';
import { fuzzyMatches } from './fuzzy-match';

test.describe('fuzzyMatches', () => {
  test('finds a title or author by part of a word', () => {
    expect(fuzzyMatches('pirane', 'Piranesi', 'Susanna Clarke')).toBe(true);
    expect(fuzzyMatches('susanna', 'Piranesi', 'Susanna Clarke')).toBe(true);
    expect(fuzzyMatches('hail mary', 'Project Hail Mary')).toBe(true);
  });

  test('forgives a typo in a longer word', () => {
    expect(fuzzyMatches('piranesy', 'Piranesi', 'Susanna Clarke')).toBe(true);
    expect(fuzzyMatches('secrt history', 'The Secret History')).toBe(true);
    expect(fuzzyMatches('klaara', 'Klara and the Sun')).toBe(true);
  });

  test('two swapped letters count as one slip', () => {
    expect(fuzzyMatches('tolkein', 'The Hobbit', 'J.R.R. Tolkien')).toBe(true);
    expect(fuzzyMatches('pirenasi', 'Piranesi')).toBe(true);
    expect(fuzzyMatches('le gwin', 'Earthsea', 'Ursula K. Le Guin')).toBe(true);
    expect(fuzzyMatches('dude', 'Dune')).toBe(false);
    expect(fuzzyMatches('duen', 'Dune', 'Frank Herbert')).toBe(true);
    expect(fuzzyMatches('dnue', 'Circe', 'Madeline Miller')).toBe(false);
  });

  test('does not match unrelated books, and short words must be exact', () => {
    expect(fuzzyMatches('dune', 'Piranesi', 'Susanna Clarke')).toBe(false);
    expect(fuzzyMatches('piranesy dune', 'Piranesi', 'Susanna Clarke')).toBe(false);
    expect(fuzzyMatches('sun', 'Circe', 'Madeline Miller')).toBe(false);
    expect(fuzzyMatches('   ', 'Circe')).toBe(false);
  });

  test('works across scripts and accents', () => {
    expect(fuzzyMatches('ishiguro', 'Klara and the Sun', 'Kazuo Ishiguro')).toBe(true);
    expect(fuzzyMatches('garcia marquez', 'Cien años de soledad', 'Gabriel García Márquez')).toBe(true);
  });
});
