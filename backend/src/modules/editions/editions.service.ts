import { prisma } from '../../config/prisma';
import { platform } from '../../platform';
import { logger } from '../../lib/logger';
import { AppError } from '../../lib/app-error';
import type { CreateCopyInput, CreateEditionInput } from './editions.schema';
import { workspaceOf } from '../../platform/scope';

export interface EditionDto {
  id: string;
  format: string;
  publisher: string | null;
}

export interface CopyDto {
  id: string;
  editionId: string;
  digitalFileId: string | null;
}

// Editions are added from a work already in the caller's library — never
// for an arbitrary workId (ownership checked here via the query's where
// clause, CODING_STANDARDS.md §6, not as a separate after-the-fact check).
export async function createEdition(userId: string, input: CreateEditionInput): Promise<EditionDto> {
  const userWork = await prisma.userWork.findUnique({
    where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: input.workId } },
  });
  if (!userWork) {
    throw new AppError('NOT_FOUND', 'Work not found in your library');
  }

  const edition = await prisma.edition.create({
    data: {
      workspaceId: workspaceOf(userId),
      workId: input.workId,
      format: input.format,
      publisher: input.publisher ?? null,
      language: input.language ?? null,
      isbn: input.isbn ?? null,
      createdById: userId,
    },
  });

  return { id: edition.id, format: edition.format, publisher: edition.publisher };
}

export async function createCopy(userId: string, input: CreateCopyInput): Promise<CopyDto> {
  const edition = await prisma.edition.findUnique({
    where: { id: input.editionId },
    include: { work: { include: { users: { where: { userId } } } } },
  });
  if (!edition || edition.work.users.length === 0) {
    throw new AppError('NOT_FOUND', 'Edition not found in your library');
  }

  if (input.digitalFileId) {
    const conflicting = await prisma.copy.findUnique({ where: { digitalFileId: input.digitalFileId } });
    if (conflicting) {
      throw new AppError('CONFLICT', 'This digital file is already attached to another copy');
    }
  }

  const copy = await prisma.copy.create({
    data: {
      userId,
      editionId: input.editionId,
      digitalFileId: input.digitalFileId ?? null,
    },
  });

  return { id: copy.id, editionId: copy.editionId, digitalFileId: copy.digitalFileId };
}

/**
 * Removes an edition the reader added: their copies and files of it. One that carries reading history, notes or
 * highlights stays, since that record is theirs to keep (SRS §6.4).
 */
export async function deleteEdition(userId: string, editionId: string): Promise<void> {
  const edition = await prisma.edition.findUnique({
    where: { id: editionId },
    include: { copies: { include: { digitalFile: true } }, work: { include: { users: { where: { userId } } } } },
  });
  const mine = edition?.copies.filter((copy) => copy.userId === userId) ?? [];
  if (!edition || edition.work.users.length === 0 || (mine.length === 0 && (edition.copies.length > 0 || (edition.createdById !== null && edition.createdById !== userId)))) {
    throw new AppError('NOT_FOUND', 'Edition not found in your library');
  }
  const copyIds = mine.map((copy) => copy.id);
  const inUse = { where: { copyId: { in: copyIds } } };
  const history = await Promise.all([
    prisma.readingSession.count(inUse),
    prisma.note.count(inUse),
    prisma.annotation.count(inUse),
    prisma.bookmark.count(inUse),
  ]);
  if (history.some((n) => n > 0)) {
    throw new AppError('CONFLICT', 'This edition has your reading history, notes or highlights, so it is kept.');
  }
  const files = mine.flatMap((copy) => (copy.digitalFile ? [copy.digitalFile] : []));
  await prisma.$transaction(async (tx) => {
    await tx.copy.deleteMany({ where: { id: { in: copyIds } } });
    await tx.digitalFile.deleteMany({ where: { id: { in: files.map((file) => file.id) } } });
    await tx.chapterTranslation.deleteMany({ where: { userId, editionId } });
    if (edition.copies.length === mine.length && (await tx.chapterTranslation.count({ where: { editionId } })) === 0) {
      await tx.edition.delete({ where: { id: editionId } });
    }
  });
  for (const file of files) {
    await platform()
      .files.delete(file.storageKey)
      .catch((err) => logger.warn({ err }, 'A removed edition left its file in storage'));
  }
}
