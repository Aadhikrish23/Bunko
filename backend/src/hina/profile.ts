import { prisma } from '../config/prisma';

const seen = new Set<string>();

/**
 * Bunko's own record of a person in a workspace, made the first time they use it. The name stays empty (and
 * follows Hina's name for them) until they edit it in Bunko.
 */
export async function ensureProfile(userId: string, workspaceId: string): Promise<void> {
  const key = `${workspaceId}:${userId}`;
  if (seen.has(key)) return;
  await prisma.user.createMany({ data: { id: userId, workspaceId, displayName: '' }, skipDuplicates: true });
  seen.add(key);
}
