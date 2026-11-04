import type { ChapterGraph } from './chapter-graph';

// How long an OCR run may go without saving progress (it saves every few pages) before it is
// taken to have died with its worker, and how long a failed run waits before trying again.
export const OCR_STALE_MS = 10 * 60 * 1000;
export const OCR_RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;

/** Whether this edition is a scanned PDF whose text OCR should now be started (or restarted) for. */
export function needsOcr(graph: ChapterGraph, now: number = Date.now()): boolean {
  if (graph.format !== 'PDF' || graph.hasTextLayer) return false;
  const ocr = graph.ocr;
  // Text from an earlier OCR run (before progress was recorded) is as good as a finished one.
  if (!ocr) return !graph.units.some((unit) => unit.text.length > 0);
  const age = now - Date.parse(ocr.updatedAt);
  if (ocr.status === 'done') return false;
  if (ocr.status === 'running') return age > OCR_STALE_MS;
  return age > OCR_RETRY_AFTER_FAILURE_MS;
}
