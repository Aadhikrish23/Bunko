import { prisma } from '../../config/prisma';
import { scope } from '../../platform/scope';
import type { UpdateProfileInput } from './users.schema';

export interface ProfileDto {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
}

function toDto(user: { id: string; email: string; displayName: string; createdAt: Date }): ProfileDto {
  // Inside a host, a profile whose name was never edited follows the host's name for the person.
  const displayName = user.displayName || scope.getStore()?.displayName || 'Reader';
  return { id: user.id, email: user.email, displayName, createdAt: user.createdAt };
}

// Both operations are scoped to `userId` (== req.user.id, never a
// client-supplied id) — there is no route parameter that accepts another
// user's id, so "fetch another user's profile" is not a reachable path.
export async function getProfile(userId: string): Promise<ProfileDto> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return toDto(user);
}

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<ProfileDto> {
  const user = await prisma.user.update({ where: { id: userId }, data: input });
  return toDto(user);
}
