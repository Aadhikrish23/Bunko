import { randomUUID } from 'crypto';
import type { Request } from 'express';
import pinoHttp from 'pino-http';
import { pinoLogger as logger } from '../standalone/logger';

// Structured request/response logging with a requestId correlated across
// the request's lifecycle (SRS §32). userId is attached once auth
// middleware has run, since pino-http logs completion after the whole
// request/response cycle. pino-http types its callback params against
// Node's IncomingMessage, not Express's augmented Request, hence the cast.
export const requestLogger = pinoHttp({
  logger,
  genReqId: (_req, res) => {
    const id = randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customProps: (req) => ({ userId: (req as Request).user?.id }),
  // Access tokens and the refresh-token cookie must never reach the logs
  // (SRS §25): anyone reading them could act as that user.
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    censor: '[redacted]',
  },
});
