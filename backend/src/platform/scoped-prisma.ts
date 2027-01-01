import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { scope } from './scope';

/** The book catalogue everybody shares. Every other table is owned by a workspace. */
export const SHARED_MODELS: ReadonlySet<string> = new Set(['Author', 'Series', 'Work', 'WorkAuthor', 'CatalogueBook']);

type Row = Record<string, unknown>;

/**
 * The one place the workspace scope is added to queries (Hina module contract §5.3): every read, update and
 * delete on a user table is limited to the current workspace and every insert is stamped with it. Nested
 * reads (`include`) and raw SQL are not covered and filter for themselves; in Hina, row-level security is the
 * backstop for both.
 */
export function scopeClient(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          if (SHARED_MODELS.has(model)) return query(args);
          const workspaceId = scope.getStore()?.workspaceId;
          const stamp = (data: Row): Row => {
            if (data.workspaceId) return data;
            // A new account outside any request (standalone registration) starts its own workspace.
            if (model === 'User' && !workspaceId) {
              const id = (data.id as string | undefined) ?? randomUUID();
              return { ...data, id, workspaceId: id };
            }
            return { ...data, workspaceId: workspaceId ?? data.userId };
          };
          const op = operation as string;
          const next = { ...(args as Row) };
          if (op === 'create') next.data = stamp(next.data as Row);
          else if (op === 'createMany' || op === 'createManyAndReturn') {
            const data = next.data as Row | Row[];
            next.data = Array.isArray(data) ? data.map(stamp) : stamp(data);
          } else {
            if (op === 'upsert') next.create = stamp(next.create as Row);
            if (workspaceId) next.where = { ...(next.where as Row | undefined), workspaceId };
          }
          return query(next as typeof args);
        },
      },
    },
  }) as unknown as PrismaClient;
}
