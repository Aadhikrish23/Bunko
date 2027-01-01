// Reads the environment and wires up the standalone services; must come before anything that uses them.
import './standalone/bootstrap';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { apiRoutes } from './api-routes';
import { env } from './config/env';
import { mountApiDocs } from './docs/swagger';
import { errorHandler } from './middleware/error-handler';
import { notFoundHandler } from './middleware/not-found';
import { requestLogger } from './middleware/request-logger';
import { sendOk } from './lib/response';
import { authRouter } from './modules/auth/auth.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { aiRouter } from './modules/ai/ai.routes';
import assistantRouter from './modules/assistant/aiRoutes';
import {
  soundtrackForWorkRouter,
  soundtrackMappingsRouter,
  soundtracksRouter,
} from './modules/soundtrack/soundtrack.routes';

export function createApp(): Express {
  const app = express();

  app.use(requestLogger);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          origin === env.FRONTEND_ORIGIN ||
          /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+|26\.\d+\.\d+\.\d+)(:\d+)?$/.test(
            origin,
          )
        ) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    }),
  );

  app.use(cookieParser());
  // Takes bigger files than the rest of the API, so it is mounted before the 100 KB body limit.
  app.use('/api/v1/imports', importsRouter);
  app.use(express.json());

  // Placeholder health check — proves the base server runs (T-001).
  app.get('/health', (_req, res) => {
    sendOk(res, { status: 'ok' });
  });

  mountApiDocs(app);

  app.use('/api/v1/auth', authRouter);
  // Shared with the Hina module (api-routes.ts).
  for (const [path, router] of apiRoutes) app.use(path, router);
  app.use('/api/v1/works', soundtrackForWorkRouter);
  app.use('/api/v1/soundtracks', soundtracksRouter);
  app.use('/api/v1/soundtrack-mappings', soundtrackMappingsRouter);
  app.use('/api/v1/ai', aiRouter);
  // Library assistant chat (Phase 12, SRS §20.6).
  app.use('/api/v1/assistant', assistantRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
