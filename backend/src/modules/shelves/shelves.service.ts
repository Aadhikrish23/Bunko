import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import type { AssignWorkInput, CreateShelfInput, SaveArrangementInput } from './shelves.schema';
import { workspaceOf } from '../../platform/scope';

export interface ShelfDto {
  id: string;
  name: string;
}

export async function listShelves(userId: string): Promise<ShelfDto[]> {
  const shelves = await prisma.shelf.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { name: 'asc' }] });
  return shelves.map((shelf) => ({ id: shelf.id, name: shelf.name }));
}

export async function createShelf(userId: string, input: CreateShelfInput): Promise<ShelfDto> {
  // Exact-name uniqueness per user (T-016) is enforced by @@unique([userId, name]) — a collision
  // surfaces as Prisma P2002, mapped to 409 CONFLICT by the global error handler. A name that
  // differs only by case or surrounding spaces ("sci-fi" next to "Sci-Fi") is the same shelf to
  // a reader, so it's refused here too, naming the one they already have (R11-11).
  const name = input.name.trim();
  const existing = await prisma.shelf.findFirst({
    where: { userId, name: { equals: name, mode: 'insensitive' } },
  });
  if (existing) {
    throw new AppError('CONFLICT', `You already have a shelf called "${existing.name}".`);
  }
  const shelf = await prisma.shelf.create({ data: { userId, name } });
  return { id: shelf.id, name: shelf.name };
}

export async function renameShelf(userId: string, shelfId: string, input: CreateShelfInput): Promise<ShelfDto> {
  await requireOwnShelf(userId, shelfId);
  const name = input.name.trim();
  if (!name) throw new AppError('VALIDATION_ERROR', 'Give the shelf a name.');
  const taken = await prisma.shelf.findFirst({
    where: { userId, id: { not: shelfId }, name: { equals: name, mode: 'insensitive' } },
  });
  if (taken) {
    throw new AppError('CONFLICT', `You already have a shelf called "${taken.name}".`);
  }
  const shelf = await prisma.shelf.update({ where: { id: shelfId }, data: { name } });
  return { id: shelf.id, name: shelf.name };
}

async function requireOwnShelf(userId: string, shelfId: string) {
  const shelf = await prisma.shelf.findFirst({ where: { id: shelfId, userId } });
  if (!shelf) {
    throw new AppError('NOT_FOUND', 'Shelf not found');
  }
  return shelf;
}

export async function deleteShelf(userId: string, shelfId: string): Promise<void> {
  await requireOwnShelf(userId, shelfId);
  // Assigning/removing a work from one shelf must not affect others
  // (T-016) — deleting a shelf only ever touches its own ShelfWork rows.
  await prisma.shelfWork.deleteMany({ where: { shelfId } });
  // SoundtrackMapping.targetKey is polymorphic (no FK), so a shelf's
  // soundtrack association is removed here explicitly.
  await prisma.soundtrackMapping.deleteMany({ where: { userId, targetType: 'SHELF', targetKey: shelfId } });
  await prisma.shelf.delete({ where: { id: shelfId } });
}

// A book belongs to at most one custom shelf at a time (SRS §15.2, T-115). Assigning it to a
// shelf it's already on is a no-op; assigning it to a *different* shelf is a 409 naming the
// shelf it's already on, unless confirmMove says to move it — which replaces the old membership
// with the new one in a single transaction, never leaving it on both.
export async function assignWorkToShelf(userId: string, shelfId: string, input: AssignWorkInput): Promise<void> {
  await requireOwnShelf(userId, shelfId);

  const userWork = await prisma.userWork.findUnique({
    where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId: input.workId } },
  });
  if (!userWork) {
    throw new AppError('NOT_FOUND', 'Work not found in your library');
  }

  const existing = await prisma.shelfWork.findUnique({
    where: { userWorkId: userWork.id },
    include: { shelf: true },
  });

  if (existing && existing.shelfId === shelfId) return; // already here

  if (existing && !input.confirmMove) {
    throw new AppError('CONFLICT', `Already on "${existing.shelf.name}" — move it here?`, undefined, [
      { field: 'shelfId', issue: existing.shelfId },
      { field: 'shelfName', issue: existing.shelf.name },
    ]);
  }

  if (existing) {
    await prisma.$transaction([
      prisma.shelfWork.delete({ where: { shelfId_userWorkId: { shelfId: existing.shelfId, userWorkId: userWork.id } } }),
      prisma.shelfWork.create({ data: { workspaceId: workspaceOf(userId), shelfId, userWorkId: userWork.id } }),
    ]);
    return;
  }

  await prisma.shelfWork.create({ data: { workspaceId: workspaceOf(userId), shelfId, userWorkId: userWork.id } });
}

export async function removeWorkFromShelf(userId: string, shelfId: string, workId: string): Promise<void> {
  await requireOwnShelf(userId, shelfId);

  const userWork = await prisma.userWork.findUnique({ where: { workspaceId_userId_workId: { workspaceId: workspaceOf(userId), userId, workId } } });
  if (!userWork) {
    return; // nothing to remove — a no-op is the safe idempotent outcome here
  }

  await prisma.shelfWork.deleteMany({ where: { shelfId, userWorkId: userWork.id } });
}

export interface ArrangementDto {
  tabKey: string;
  workIds: string[];
}

// 'shelf:<uuid>' keys name a real Shelf the caller must own; 'all' and
// 'status:*' keys are computed client-side views with nothing to own.
async function assertTabKeyAccessible(userId: string, tabKey: string): Promise<void> {
  if (tabKey.startsWith('shelf:')) {
    await requireOwnShelf(userId, tabKey.slice('shelf:'.length));
  }
}

export async function getShelfArrangement(userId: string, tabKey: string): Promise<ArrangementDto> {
  await assertTabKeyAccessible(userId, tabKey);
  const arrangement = await prisma.shelfArrangement.findUnique({ where: { workspaceId_userId_tabKey: { workspaceId: workspaceOf(userId), userId, tabKey } } });
  return { tabKey, workIds: arrangement?.workIds ?? [] };
}

export async function saveShelfArrangement(
  userId: string,
  tabKey: string,
  input: SaveArrangementInput,
): Promise<ArrangementDto> {
  await assertTabKeyAccessible(userId, tabKey);
  await prisma.shelfArrangement.upsert({
    where: { workspaceId_userId_tabKey: { workspaceId: workspaceOf(userId), userId, tabKey } },
    create: { userId, tabKey, workIds: input.workIds },
    update: { workIds: input.workIds },
  });
  return { tabKey, workIds: input.workIds };
}
