import { test, expect } from '@playwright/test';
import { bestCandidate, describeCandidate, titlesAsked } from '../src/modules/assistant/domains/books/conversation/externalFacts';
import type { MetadataCandidate } from '../src/modules/metadata/metadata.service';

// The books pack's catalogue lookup: which book was asked about, which catalogue entry is it, and
// what is said about it (only what the catalogue gives). Pure pieces; the live lookup is not run here.

const candidate = (over: Partial<MetadataCandidate>): MetadataCandidate => ({
  externalSource: 'open-library',
  externalId: 'x',
  title: 'Piranesi',
  authors: ['Susanna Clarke'],
  coverImageUrl: null,
  firstPublishYear: 2020,
  ...over,
});

test.describe('titlesAsked', () => {
  test('finds the book in the ways people ask about one', () => {
    expect(titlesAsked('tell me about the left hand of darkness')).toEqual(['the left hand of darkness']);
    expect(titlesAsked("what's piranesi about?")).toEqual(['piranesi']);
    expect(titlesAsked('is project hail mary worth reading?')).toEqual(['project hail mary']);
    expect(titlesAsked('should i read dune next')).toEqual(['dune']);
    expect(titlesAsked('who wrote norwegian wood')).toEqual(['norwegian wood']);
    expect(titlesAsked('when was the secret history published?')).toEqual(['the secret history']);
    expect(titlesAsked('something like circe')).toEqual(['circe']);
    expect(titlesAsked('give me a summary of snow country')).toEqual(['snow country']);
  });

  test('"it", "this book" and other non-titles are not titles', () => {
    expect(titlesAsked('is it worth reading?')).toEqual([]);
    expect(titlesAsked('tell me about this book')).toEqual([]);
    expect(titlesAsked('what is that about')).toEqual([]);
    expect(titlesAsked('something like that')).toEqual([]);
    expect(titlesAsked('what should i read next')).toEqual([]);
  });

  test('quotes and "the book" are dropped, an author is kept to help the search', () => {
    expect(titlesAsked('tell me about "Kafka on the Shore"')).toEqual(['Kafka on the Shore']);
    expect(titlesAsked('tell me about the book circe')).toEqual(['circe']);
    expect(titlesAsked('tell me about piranesi by susanna clarke')).toEqual(['piranesi by susanna clarke']);
  });
});

test.describe('bestCandidate', () => {
  test('picks the entry that is the book, and none when nothing is close', () => {
    const results = [
      candidate({ title: 'Piranesi', authors: ['Susanna Clarke'] }),
      candidate({ title: 'Giovanni Battista Piranesi: The Complete Etchings', authors: ['Luigi Ficacci'], firstPublishYear: 2000 }),
    ];
    expect(bestCandidate('piranesi', results)?.authors).toEqual(['Susanna Clarke']);
    expect(bestCandidate('the left hand of darkness', results)).toBeUndefined();
    expect(bestCandidate('piranesi', [])).toBeUndefined();
  });

  test('a named author breaks a tie between books with the same title', () => {
    const results = [candidate({ title: 'Circe', authors: ['Someone Else'] }), candidate({ title: 'Circe', authors: ['Madeline Miller'] })];
    expect(bestCandidate('circe by madeline miller', results)?.authors).toEqual(['Madeline Miller']);
  });

  test('of two entries for the same book, the one with more facts wins', () => {
    const bare = candidate({ title: 'Dune', authors: [], firstPublishYear: null });
    const full = candidate({ title: 'Dune', authors: ['Frank Herbert'], firstPublishYear: 1965, description: 'A desert planet.' });
    expect(bestCandidate('dune', [bare, full])).toBe(full);
  });
});

test.describe('describeCandidate', () => {
  test('says only what the catalogue gives', () => {
    expect(describeCandidate(candidate({ title: 'Dune', authors: ['Frank Herbert'], firstPublishYear: 1965 }))).toBe(
      'Dune (by Frank Herbert; a catalogue edition dated 1965 (an edition date, not necessarily when the book first appeared: do not call it the original publication year)).',
    );
    expect(describeCandidate(candidate({ title: 'Obscure', authors: [], firstPublishYear: null }))).toBe('Obscure.');
  });

  test('leaves out Open Library\'s "description": it is the book\'s own first sentence, not a blurb', () => {
    const line = describeCandidate(candidate({ title: 'Dune', externalSource: 'open-library', description: 'First sentence of the book itself.' }));
    expect(line).not.toContain('First sentence');
    expect(line).not.toContain('Catalogue blurb');
  });

  test('adds the blurb, shortened, and the series and language when known', () => {
    const line = describeCandidate(
      candidate({ title: 'Dune', externalSource: 'google-books', seriesName: 'Dune Chronicles', originalLanguage: 'English', description: `${'word '.repeat(200)}` }),
    );
    expect(line).toContain('part of the Dune Chronicles series');
    expect(line).toContain('originally in English');
    expect(line).toContain('Catalogue blurb: word');
    expect(line.endsWith('…')).toBe(true);
    expect(line.length).toBeLessThan(700);
  });
});
