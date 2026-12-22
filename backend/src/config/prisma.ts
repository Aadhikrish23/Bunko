import type { PrismaClient } from '@prisma/client';
import { platform } from '../platform';

// Every service imports this rather than instantiating its own client. It stands for the client of whatever
// is running Bunko (platform/), already limited to the current workspace.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = platform().db();
    const value = Reflect.get(client, property) as unknown;
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
