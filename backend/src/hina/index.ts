import { Router } from 'express';
import { apiRoutes } from '../api-routes';
import { setEnv } from '../config/env';
import { setLogger } from '../lib/logger';
import { runOcrBackfill } from '../modules/reader/ocr-backfill.job';
import { runIdleTimeoutSweep } from '../modules/reading-sessions/idle-timeout.job';
import { platform, setPlatform, type ShortStore } from '../platform';
import { scope } from '../platform/scope';
import type { HinaModule, ModuleContext } from './contract';
import { hinaDatabase } from './db';
import { toProblem } from './errors';
import { fromProxied, hinaFiles, toProxied } from './media';
import { overview } from './overview';
import { ensureProfile } from './profile';
import { hinaSettings } from './settings';
import { tools, useClock } from './tools';

/** Short-lived values (pending uploads, search results). Kept in memory: Hina offers no Redis. */
function memoryStore(clock: () => Date): ShortStore {
  const entries = new Map<string, { value: string; until: number }>();
  return {
    async get(key) {
      const entry = entries.get(key);
      if (!entry || entry.until > clock().getTime()) return entry?.value ?? null;
      entries.delete(key);
      return null;
    },
    async set(key, value, ttlSeconds) {
      if (entries.size >= 1000) entries.delete(entries.keys().next().value as string);
      entries.set(key, { value, until: clock().getTime() + ttlSeconds * 1000 });
    },
    async del(key) {
      entries.delete(key);
    },
  };
}

function logSink(ctx: ModuleContext) {
  const write = (level: 'info' | 'warn' | 'error') => (details: unknown, message?: string) => {
    if (typeof details === 'string') return ctx.logger[level](details);
    const fields = { ...(details as Record<string, unknown>) };
    if (fields.err instanceof Error) fields.err = fields.err.message;
    ctx.logger[level](message ?? level, fields);
  };
  return { info: write('info'), warn: write('warn'), error: write('error') };
}

export function createModule(ctx: ModuleContext): HinaModule {
  const settings = hinaSettings(ctx.config);
  const cache = memoryStore(ctx.clock);
  const files = hinaFiles(ctx.files, cache);
  const database = hinaDatabase(ctx);

  useClock(ctx.clock);
  setEnv(settings);
  setLogger(logSink(ctx));
  setPlatform({
    db: () => database.client(),
    files: files.store,
    cache,
    jobs: {
      ocrBackfill: (editionId) => ctx.jobs.enqueue('ocr', { editionId, workspaceId: scope.getStore()?.workspaceId }),
    },
    authenticate(req) {
      const { userId, workspaceId, displayName } = ctx.auth.getAuth(req);
      return { userId, workspaceId, displayName, email: '' };
    },
    get catalogue() {
      return ctx.config.BUNKO_CATALOG_LOOKUP !== 'off';
    },
    // Keep the OCR language data in memory: a module writes files only through ctx.files.
    ocrOptions: { cacheMethod: 'none' },
  });

  ctx.jobs.handle('ocr', async (payload) => {
    const { editionId, workspaceId } = payload as { editionId: string; workspaceId: string };
    await scope.run({ userId: '', workspaceId }, () => runOcrBackfill(editionId));
  });
  // Ends reading sessions left open, one workspace at a time.
  ctx.jobs.schedule('idle-sessions', '* * * * *', () =>
    ctx.db.forEachWorkspace((workspaceId) =>
      scope.run({ userId: '', workspaceId }, async () => {
        await runIdleTimeoutSweep(ctx.clock());
      }),
    ),
  );

  const router = Router();
  router.use(files.router);

  // What the screens send and receive, adjusted for Hina.
  router.use((req, res, next) => {
    const extended = req as typeof req & { requestId?: string };
    // Bunko's controllers log and number requests the way the standalone server's middleware sets them up.
    Object.assign(extended, { id: extended.requestId ?? '', log: logSink(ctx) });
    req.body = fromProxied(req.body ?? {});
    const json = res.json.bind(res);
    res.json = (body: unknown) => json(toProxied(JSON.parse(JSON.stringify(body ?? null))));
    next();
  });

  // Every API route needs a signed-in person, who gets a profile here the first time.
  router.use('/api', (req, _res, next) => {
    let caller;
    try {
      caller = platform().authenticate(req);
    } catch (err) {
      next(err);
      return;
    }
    const { userId, workspaceId } = caller;
    scope.run({ userId, workspaceId }, () => {
      ensureProfile(userId, workspaceId).then(() => next(), next);
    });
  });
  for (const [path, api] of apiRoutes) router.use(path, api);

  router.use((err: unknown, _req: unknown, _res: unknown, next: (err: unknown) => void) => next(toProblem(err)));

  return {
    router,
    tools,
    overview,
    async health() {
      try {
        await ctx.db.pool.query('select 1');
        return { ok: true };
      } catch (err) {
        ctx.logger.warn('health check failed', { error: (err as Error).message });
        return { ok: false };
      }
    },
    async onShutdown() {
      await database.close();
    },
  };
}
