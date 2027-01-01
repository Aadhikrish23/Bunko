import { workspaceOf } from '../../platform/scope';
import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import type { ChapterGraph } from '../reader/chapter-graph';
import { ensureIndexed } from '../reader/reader.service';
import { callAi } from './ai-client';
import { availability, countGeneration } from './ai.service';

// A plot question answered only from the chapters this reader has already read (SRS §20.6, the
// spoiler boundary). It sends those chapters' text to the AI provider, so it needs the same
// book-text consent as chapter summaries. Chapters after the reader's place are never sent.

type Unit = ChapterGraph['units'][number];

const ANSWER_TIMEOUT_MS = 120_000;
export const MAX_EXCERPT_CHARS = 24_000;
const PER_CHAPTER_CHARS = 5_000;

const STOP = new Set(['what', 'when', 'where', 'which', 'does', 'did', 'was', 'were', 'who', 'whom', 'whose', 'why', 'how', 'the', 'and', 'that', 'this', 'with', 'from', 'about', 'there', 'their', 'they', 'them', 'have', 'has', 'had', 'happen', 'happens', 'happened', 'book', 'story', 'tell', 'say', 'said', 'turn', 'out']);

const words = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !STOP.has(w));

/**
 * The part of what's been read that bears on the question: all of it when it is short, else the chapters
 * that share the most words with the question plus the one the reader is on, in reading order.
 */
export function pickExcerpts(read: Unit[], question: string, limit = MAX_EXCERPT_CHARS): string {
  const withText = read.filter((u) => u.text.trim().length > 0);
  const total = withText.reduce((sum, u) => sum + u.text.trim().length, 0);
  const block = (u: Unit, max: number) => `[${u.label}]\n${u.text.trim().slice(0, max)}`;
  if (total <= limit) return withText.map((u) => block(u, limit)).join('\n\n');
  const asked = new Set(words(question));
  const scored = withText
    .map((unit, index) => {
      const present = new Set(words(unit.text));
      let score = 0;
      for (const w of asked) if (present.has(w)) score++;
      return { unit, index, score };
    })
    .sort((a, b) => b.score - a.score || b.index - a.index);
  // The chapter they are on is half the budget at most, so a relevant earlier one always fits.
  const chosen = new Map<number, number>();
  const tail = Math.min(PER_CHAPTER_CHARS, Math.floor(limit / 2), withText[withText.length - 1]!.text.trim().length);
  chosen.set(withText.length - 1, tail);
  let used = tail;
  for (const entry of scored) {
    if (chosen.has(entry.index)) continue;
    if (entry.score === 0 && chosen.size >= 2) break;
    const size = Math.min(PER_CHAPTER_CHARS, entry.unit.text.trim().length, limit - used);
    if (size < 800) continue;
    chosen.set(entry.index, size);
    used += size;
  }
  return [...chosen]
    .sort((a, b) => a[0] - b[0])
    .map(([i, size]) => block(withText[i]!, size))
    .join('\n\n');
}

export interface BookAnswer {
  answer: string;
  readThrough: string;
}

export async function answerFromChaptersRead(userId: string, workId: string, question: string): Promise<BookAnswer> {
  const consent = await prisma.aiConsent.findUnique({ where: { workspaceId_userId: { workspaceId: workspaceOf(userId), userId } } });
  if (!consent?.translation) {
    throw new AppError(
      'FORBIDDEN',
      'To answer that I have to send the chapters you’ve read to the AI service, which needs the book-text setting turned on first. You can switch it on in Settings, under “Translation and chapter summaries”.',
    );
  }
  const own = await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } }, include: { work: { select: { title: true } } } });
  if (!own) throw new AppError('NOT_FOUND', 'That book isn’t in your library.');

  const copy = await prisma.copy.findFirst({
    where: { userId, edition: { workId }, digitalFile: { isNot: null }, NOT: { edition: { format: 'PHYSICAL' } } },
    include: { edition: true, digitalFile: true },
    orderBy: { acquiredAt: 'desc' },
  });
  if (!copy || !copy.digitalFile) {
    throw new AppError('NOT_FOUND', 'You don’t have a digital copy of that book in Bunko, so I have no text to answer from without guessing.');
  }

  const graph = await ensureIndexed(copy.edition, copy.digitalFile);
  const finished = own.status === 'FINISHED';
  let read: Unit[];
  if (finished) {
    read = graph.units;
  } else {
    const journey = await prisma.readingJourney.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } }, include: { canonicalPosition: true } });
    const at = journey?.canonicalPosition?.structuralId;
    const index = at ? graph.units.findIndex((u) => u.structuralId === at) : -1;
    if (index < 0) {
      throw new AppError(
        'NOT_FOUND',
        'I don’t know how far you’ve read in that book yet, so I can’t answer without risking a spoiler. Open it, read a little, and ask again.',
      );
    }
    read = graph.units.slice(0, index + 1);
  }
  const readable = read.filter((u) => u.text.trim().length > 0);
  if (readable.length === 0) throw new AppError('NOT_FOUND', 'There’s no text in the part you’ve read for me to answer from.');
  if (!(await availability()).translation) throw new AppError('AI_UNAVAILABLE', 'Answers from your chapters aren’t set up on this server yet.');
  await countGeneration(userId);

  const readThrough = readable[readable.length - 1]!.label;
  const result = await callAi<{ answer: string }>(
    'POST',
    '/internal/book-answer',
    { userId, title: own.work.title, readThrough, question: question.slice(0, 1000), excerpts: pickExcerpts(readable, question) },
    ANSWER_TIMEOUT_MS,
  );
  return { answer: result.answer, readThrough };
}
