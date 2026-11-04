import { test, expect } from '@playwright/test';
import type { ChapterGraph } from '../src/modules/reader/chapter-graph';
import { needsOcr, OCR_RETRY_AFTER_FAILURE_MS, OCR_STALE_MS, OCR_VERSION } from '../src/modules/reader/ocr-state';

// When a scanned PDF's text is (re)started: never for a book that has text, never while a run is
// alive, but again when a run died or an old run left nothing.
const now = Date.parse('2026-11-04T12:00:00Z');
const unit = (text: string) => ({ structuralId: '1', label: 'Page 1', order: 0, pageNumber: 1, textAnchors: [], text });
const graph = (over: Partial<ChapterGraph>): ChapterGraph => ({ version: 4, format: 'PDF', units: [unit('')], hasTextLayer: false, ...over });
const ocr = (status: 'running' | 'done' | 'failed', msAgo: number) => ({
  status,
  pagesDone: 1,
  totalPages: 2,
  updatedAt: new Date(now - msAgo).toISOString(),
  version: OCR_VERSION,
});

test.describe('needsOcr', () => {
  test('a scanned PDF with no text and no run needs one; text, EPUBs and native text layers do not', () => {
    expect(needsOcr(graph({}), now)).toBe(true);
    expect(needsOcr(graph({ units: [unit('Some text')] }), now)).toBe(false);
    expect(needsOcr(graph({ hasTextLayer: true }), now)).toBe(false);
    expect(needsOcr(graph({ format: 'EPUB' }), now)).toBe(false);
  });

  test('a live run is left alone, a dead one is restarted', () => {
    expect(needsOcr(graph({ ocr: ocr('running', 30_000) }), now)).toBe(false);
    expect(needsOcr(graph({ ocr: ocr('running', OCR_STALE_MS + 1) }), now)).toBe(true);
    // Text read so far does not make a dead run alive.
    expect(needsOcr(graph({ units: [unit('page one')], ocr: ocr('running', OCR_STALE_MS + 1) }), now)).toBe(true);
  });

  test('a finished run is final, a failed one waits before trying again', () => {
    expect(needsOcr(graph({ ocr: ocr('done', 10 * OCR_RETRY_AFTER_FAILURE_MS) }), now)).toBe(false);
    expect(needsOcr(graph({ ocr: ocr('failed', 60_000) }), now)).toBe(false);
    expect(needsOcr(graph({ ocr: ocr('failed', OCR_RETRY_AFTER_FAILURE_MS + 1) }), now)).toBe(true);
  });
});

test.describe('needsOcr and the reading version', () => {
  test('a book read by an older version is read again, unless that run is still alive', () => {
    const g = (status: 'running' | 'done', msAgo: number, version: number) =>
      graph({ units: [unit('old text')], ocr: { ...ocr(status, msAgo), version } });
    expect(needsOcr(g('done', 1000, OCR_VERSION - 1), now)).toBe(true);
    expect(needsOcr(g('running', 30_000, OCR_VERSION - 1), now)).toBe(false);
    expect(needsOcr(g('running', OCR_STALE_MS + 1, OCR_VERSION - 1), now)).toBe(true);
    expect(needsOcr(g('done', 1000, OCR_VERSION), now)).toBe(false);
  });
});
