import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import type { ChapterGraph } from '../reader/chapter-graph';
import { ensureIndexed } from '../reader/reader.service';
import { callAi } from './ai-client';
import { availability, countGeneration } from './ai.service';
import { workspaceOf } from '../../platform/scope';

// A short summary of one chapter of a book the reader holds, for the Assistant (SRS §20.6). It
// sends that chapter's text to the AI provider, so it needs the same separate book-text consent
// as translation (§20.5). Nothing is stored.

// Enough of a chapter to summarize it; a longer one is summarized from its first part, and the
// reply says so.
export const MAX_SUMMARY_CHARS = 12_000;

// The reply is a few sentences; the wait is the model reading the chapter.
const SUMMARY_TIMEOUT_MS = 120_000;

export interface ChapterSummary {
  chapterLabel: string;
  summary: string;
  /** Only the first part of a long chapter was read. */
  partial: boolean;
}

type Unit = ChapterGraph['units'][number];

/** "Chapter 3", "Chapter 3: The Fall", "3. The Fall"; spelled-out numbers are the caller's to turn into digits. */
function labelledNumber(unit: Unit, number: number): boolean {
  const label = unit.label.trim();
  return new RegExp(`^(?:chapter|ch\\.?)\\s*0*${number}(?!\\d)`, 'i').test(label) || new RegExp(`^0*${number}(?!\\d)[.:)\\s-]`).test(label);
}

/** The chapter the reader means: labelled with that number, else the nth unit that has any text. */
export function findChapter(units: Unit[], number: number): Unit | undefined {
  const labelled = units.find((unit) => unit.text.trim().length > 0 && labelledNumber(unit, number));
  if (labelled) return labelled;
  // A book whose chapters carry no numbers in their labels: count the ones with text.
  const anyNumbered = units.some((unit) => /^(?:chapter|ch\.?)\s*\d+/i.test(unit.label.trim()));
  if (anyNumbered) return undefined;
  return units.filter((unit) => unit.text.trim().length > 0)[number - 1];
}

/** Which chapter: a number ("chapter 3"), a name ("A Ledger in Salt"), or one the reader's reader is on (its id). */
export type ChapterSelector = { number: number } | { name: string } | { structuralId: string };

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The chapter whose title is (or contains, or is contained in) the name asked for. */
export function findChapterByName(units: Unit[], name: string): Unit | undefined {
  const wanted = plain(name);
  if (wanted.length < 3) return undefined;
  const withText = units.filter((unit) => unit.text.trim().length > 0);
  return (
    withText.find((unit) => plain(unit.label) === wanted) ??
    withText.find((unit) => plain(unit.label).includes(wanted) || (plain(unit.label).length >= 4 && wanted.includes(plain(unit.label))))
  );
}

export async function summarizeChapter(userId: string, workId: string, selector: ChapterSelector | number): Promise<ChapterSummary> {
  const chosen: ChapterSelector = typeof selector === 'number' ? { number: selector } : selector;
  const consent = await prisma.aiConsent.findUnique({ where: { workspaceId_userId: { workspaceId: workspaceOf(userId), userId } } });
  if (!consent?.translation) {
    throw new AppError(
      'FORBIDDEN',
      'To summarize a chapter I have to send that chapter’s text to the AI service, which needs the book-text setting turned on first. You can switch it on in Settings, under “Translation and chapter summaries”.',
    );
  }

  const copy = await prisma.copy.findFirst({
    where: { userId, edition: { workId }, digitalFile: { isNot: null }, NOT: { edition: { format: 'PHYSICAL' } } },
    include: { edition: true, digitalFile: true },
    orderBy: { acquiredAt: 'desc' },
  });
  if (!copy || !copy.digitalFile) {
    throw new AppError('NOT_FOUND', 'You don’t have a digital copy of that book in Bunko, so there’s no chapter text for me to read.');
  }

  const work = await prisma.work.findUnique({ where: { id: workId }, select: { title: true } });
  const graph = await ensureIndexed(copy.edition, copy.digitalFile);
  const unit =
    'number' in chosen
      ? findChapter(graph.units, chosen.number)
      : 'name' in chosen
        ? findChapterByName(graph.units, chosen.name)
        : graph.units.find((candidate) => candidate.structuralId === chosen.structuralId);
  if (!unit || unit.text.trim().length === 0) {
    throw new AppError(
      'NOT_FOUND',
      'number' in chosen
        ? `I couldn’t find a chapter ${chosen.number} in that book’s text.`
        : 'name' in chosen
          ? `I couldn’t find a chapter called “${chosen.name}” in that book’s text.`
          : 'I couldn’t find the text of the chapter you’re on.',
    );
  }

  const text = unit.text.trim();
  if (!(await availability()).translation) {
    throw new AppError('AI_UNAVAILABLE', 'Summaries aren’t set up on this server yet.');
  }
  await countGeneration(userId);

  const partial = text.length > MAX_SUMMARY_CHARS;
  const result = await callAi<{ summary: string }>(
    'POST',
    '/internal/chapter-summary',
    { userId, title: work?.title ?? 'This book', chapterLabel: unit.label, text: text.slice(0, MAX_SUMMARY_CHARS) },
    SUMMARY_TIMEOUT_MS,
  );
  return { chapterLabel: unit.label, summary: result.summary, partial };
}
