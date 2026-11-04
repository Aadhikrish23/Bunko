import { test, expect } from '@playwright/test';
import { cleanWord, readingTextFromLines, type OcrLine } from '../src/modules/reader/ocr-text';

// A scanned page: real lines are confident, illustrations come back as short low-confidence nonsense.
const line = (text: string, confidence: number, x0 = 100, x1 = 900): OcrLine => ({ text, confidence, bbox: { x0, x1 } });

test.describe('cleanWord', () => {
  test('drops stray marks, lone digits, bars and doubtful fragments; keeps real words and page numbers', () => {
    expect(cleanWord({ text: 'நிலைகொண்டது', confidence: 95 })).toBe('நிலைகொண்டது');
    // A vowel sign that lost its letter is dropped, the word after it kept.
    expect(cleanWord({ text: '்', confidence: 80 })).toBeNull();
    expect(cleanWord({ text: '்நோக்கி', confidence: 80 })).toBe('நோக்கி');
    expect(cleanWord({ text: '1', confidence: 70 })).toBeNull();
    expect(cleanWord({ text: '8', confidence: 95 })).toBeNull();
    expect(cleanWord({ text: '|', confidence: 95 })).toBeNull();
    expect(cleanWord({ text: 'த்.|', confidence: 90 })).toBeNull();
    expect(cleanWord({ text: '435', confidence: 96 })).toBe('435');
    expect(cleanWord({ text: 'ஒரு', confidence: 50 })).toBeNull();
    expect(cleanWord({ text: 'வ', confidence: 70 })).toBeNull();
    expect(cleanWord({ text: 'நீ', confidence: 92 })).toBe('நீ');
  });

  test('a good line keeps its good words and loses the junk between them', () => {
    const text = readingTextFromLines([
      {
        text: 'பெரும் 1 நீலன் சொன்னான்',
        confidence: 88,
        bbox: { x0: 100, x1: 900 },
        words: [
          { text: 'பெரும்', confidence: 93 },
          { text: '1', confidence: 60 },
          { text: 'நீலன்', confidence: 94 },
          { text: 'சொன்னான்', confidence: 95 },
        ],
      },
    ]);
    expect(text).toBe('பெரும் நீலன் சொன்னான்');
  });
});

test.describe('readingTextFromLines', () => {
  test('drops low-confidence lines (ornaments, illustrations)', () => {
    const text = readingTextFromLines([
      line('The oil store kept the keepers ledger', 94),
      line('ri 1 t m s', 39, 100, 300),
      line('- m t l *', 0, 100, 250),
      line('She stopped coming to the customs house', 93),
    ]);
    expect(text).toBe('The oil store kept the keepers ledger She stopped coming to the customs house');
  });

  test('joins hard-wrapped lines into paragraphs, breaking after a short line and before an indented one', () => {
    const text = readingTextFromLines([
      line('A long first line of the paragraph that runs', 95),
      line('on into a second long line that fills the page', 95),
      line('and ends short.', 95, 100, 400),
      line('An indented start of the next paragraph that', 95, 160, 900),
      line('carries on to the right edge.', 95),
    ]);
    expect(text.split('\n\n')).toEqual([
      'A long first line of the paragraph that runs on into a second long line that fills the page and ends short.',
      'An indented start of the next paragraph that carries on to the right edge.',
    ]);
  });

  test('a page with nothing confident is empty, and symbol-only lines never count', () => {
    expect(readingTextFromLines([line('1! | | *', 95), line('abc def', 30)])).toBe('');
    expect(readingTextFromLines([])).toBe('');
  });

  test('works on Tamil', () => {
    expect(readingTextFromLines([line('ஒளிரும்‌ நட்சத்திரமானான்‌', 92), line('வேள்பாரி', 95, 100, 300)])).toBe(
      'ஒளிரும்‌ நட்சத்திரமானான்‌ வேள்பாரி',
    );
  });
});
