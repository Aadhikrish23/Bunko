import { expect, test } from '@playwright/test';
import { buildExtractionPrompt, buildWebQuery, parseExtractedBooks, verifyBooks, type WebPage } from '../src/modules/metadata/web-search';

const pages: WebPage[] = [
  { title: 'குமரி Kumari | Purple Book House', url: 'https://e.test/1', content: 'ஆசிரியர்: வ.கீரா பதிப்பகத்தார்: டிஸ்கவரி புக் பேலஸ் பக்கங்கள்: 374 மொழி: தமிழ்' },
  { title: 'Por Thozhil (2023) film review', url: 'https://e.test/2', content: 'Por Thozhil Pazhagu, a line from Bharathiyar' },
];

test.describe('web book search (T-174)', () => {
  test('a Tamil query gets English words so the search does not return generic pages', () => {
    expect(buildWebQuery('குமரி வ. கீரா')).toContain('Tamil novel book');
    expect(buildWebQuery('piranesi')).toBe('piranesi book author publisher');
    expect(buildWebQuery('piranesi', 'ta')).toContain('Tamil');
  });

  test('the extraction prompt carries the pages and forbids adding books from memory', () => {
    const p = buildExtractionPrompt('kumari', pages);
    expect(p).toContain('Purple Book House');
    expect(p).toMatch(/Never add a book/);
    expect(p).toMatch(/film/);
  });

  test('the model reply is parsed, with ISBN cleaned and duplicates dropped', () => {
    const raw = '```json\n[{"title":"குமரி","authors":["வ.கீரா"],"year":2024,"isbn":"978-81-19541-19-5","publisher":"டிஸ்கவரி புக் பேலஸ்","pages":"374","evidence":"ஆசிரியர்: வ.கீரா","matches":true},{"title":"குமரி","authors":["வ.கீரா"],"matches":true},{"nope":1}]\n```';
    const out = parseExtractedBooks(raw);
    expect(out).toHaveLength(1);
    expect(out[0]!.candidate).toMatchObject({ externalSource: 'web', externalId: '9788119541195', pageCount: 374, firstPublishYear: 2024 });
    expect(parseExtractedBooks('nothing')).toEqual([]);
  });

  test('exact-title check: the title must be in the pages and be what was asked for', () => {
    const ok = parseExtractedBooks('[{"title":"குமரி","authors":["வ.கீரா"],"matches":true}]');
    expect(verifyBooks('Kumari by va keera', pages, ok)).toHaveLength(1);
    // Not written in any page: invented.
    const invented = parseExtractedBooks('[{"title":"கடல் புறா","authors":["சாண்டில்யன்"],"matches":true}]');
    expect(verifyBooks('கடல்புரத்தில்', pages, invented)).toHaveLength(0);
    // The model says it is a different book.
    const other = parseExtractedBooks('[{"title":"குமரி","authors":["x"],"matches":false}]');
    expect(verifyBooks('kumari', pages, other)).toHaveLength(0);
  });

  test('a similar Tamil title is not accepted for the one typed', () => {
    const near: WebPage[] = [{ title: 'நிழல் தடயம்', url: 'https://e.test/3', content: 'நிழல் தடயம் நாவல் சுபா' }];
    const wrong = parseExtractedBooks('[{"title":"நிழல் தடயம்","authors":["சுபா"],"matches":true}]');
    expect(verifyBooks('நிழல்முற்றம்', near, wrong)).toHaveLength(0);
    expect(verifyBooks('நிழல் தடயம்', near, wrong)).toHaveLength(1);
  });

  test('a film page is not a book', () => {
    const film = parseExtractedBooks('[{"title":"Por Thozhil Pazhagu","authors":[],"matches":false}]');
    expect(verifyBooks('por thozhil pazhagu', pages, film)).toHaveLength(0);
  });
});
