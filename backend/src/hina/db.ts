import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool, type PoolClient } from 'pg';
import { scope } from '../platform/scope';
import { scopeClient } from '../platform/scoped-prisma';
import type { ModuleContext } from './contract';

const MAX_CLIENTS = 32;

/**
 * Hina's pool learns the workspace of a connection from the request's async context. Prisma 5 loses that
 * context inside its query engine, so each workspace gets its own client, over a view of the host's pool that
 * sets the workspace on every connection it hands out. Row-level security then applies as usual.
 */
function workspaceView(base: Pool, workspaceId: string): Pool {
  // The adapter checks `instanceof Pool`, so the view has the Pool prototype.
  const view = Object.create(Pool.prototype) as Pool;
  const connect = async (): Promise<PoolClient> => {
    const client = await base.connect();
    try {
      await client.query("select set_config('app.workspace_id', $1, false)", [workspaceId]);
    } catch (err) {
      client.release(err as Error);
      throw err;
    }
    return client;
  };
  const query = async (...args: unknown[]) => {
    const client = await connect();
    try {
      return await (client.query as (...a: unknown[]) => Promise<unknown>)(...args);
    } finally {
      client.release();
    }
  };
  Object.defineProperties(view, { connect: { value: connect }, query: { value: query }, on: { value: () => view } });
  return view;
}

export function hinaDatabase(ctx: ModuleContext) {
  const base = ctx.db.createPool(Pool);
  const clients = new Map<string, { raw: PrismaClient; scoped: PrismaClient }>();

  return {
    client(): PrismaClient {
      const workspaceId = scope.getStore()?.workspaceId;
      if (!workspaceId) throw new Error('Bunko touched the database outside a workspace');
      let entry = clients.get(workspaceId);
      if (entry) return entry.scoped;
      const adapter = new PrismaPg(workspaceView(base, workspaceId), { schema: ctx.db.schema });
      const raw = new PrismaClient({ adapter });
      entry = { raw, scoped: scopeClient(raw) };
      clients.set(workspaceId, entry);
      if (clients.size > MAX_CLIENTS) {
        const [oldest, evicted] = clients.entries().next().value as [string, { raw: PrismaClient }];
        clients.delete(oldest);
        void evicted.raw.$disconnect();
      }
      return entry.scoped;
    },
    async close(): Promise<void> {
      await Promise.allSettled([...clients.values()].map((entry) => entry.raw.$disconnect()));
      clients.clear();
    },
  };
}
