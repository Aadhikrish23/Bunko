import type { ChapterGraph } from './chapter-graph';

// How long an OCR run may go without saving progress (it saves every few pages) before it is
// taken to have died with its worker, and how long a failed run waits before trying again.
export const OCR_STALE_MS = 10 * 60 * 1000;
export const OCR_RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;

// Bumped when reading scanned pages into text gets better (v3: doubtful words inside a line dropped
// too; v2: only confident lines, joined into
// paragraphs), so a book read the old way is read again the next time it is opened.
export const OCR_VERSION = 3;

/** Whether this edition is a scanned PDF whose text OCR should now be started (or restarted) for. */
export function needsOcr(graph: ChapterGraph, now: number = Date.now()): boolean {
  if (graph.format !== 'PDF' || graph.hasTextLayer) return false;
  const ocr = graph.ocr;
  // Text from an earlier OCR run (before progress was recorded) is as good as a finished one.
  if (!ocr) return !graph.units.some((unit) => unit.text.length > 0);
  const age = now - Date.parse(ocr.updatedAt);
  const alive = ocr.status === 'running' && age <= OCR_STALE_MS;
  if ((ocr.version ?? 1) < OCR_VERSION) return !alive;
  if (ocr.status === 'done') return false;
  if (ocr.status === 'running') return age > OCR_STALE_MS;
  return age > OCR_RETRY_AFTER_FAILURE_MS;
}
