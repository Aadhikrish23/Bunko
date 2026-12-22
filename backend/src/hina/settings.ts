import { envSchema, type Env } from '../config/env';
import type { ModuleContext } from './contract';

/**
 * The settings Bunko's services read, on Hina: Hina's config for the few a person can set, Bunko's usual
 * defaults for the rest. The standalone server's own settings (database, Redis, S3, token secrets) have no
 * meaning here and are never read.
 */
export function hinaSettings(config: ModuleContext['config']): Env {
  const absent = 'not-used-inside-hina';
  return envSchema.parse({
    NODE_ENV: 'production',
    DATABASE_URL: absent,
    REDIS_URL: absent,
    S3_ENDPOINT: absent,
    S3_REGION: absent,
    S3_BUCKET: absent,
    S3_ACCESS_KEY_ID: absent,
    S3_SECRET_ACCESS_KEY: absent,
    JWT_ACCESS_SECRET: absent,
    JWT_REFRESH_SECRET: absent,
    GOOGLE_BOOKS_API_KEY: config.GOOGLE_BOOKS_API_KEY || undefined,
    HARDCOVER_API_KEY: config.HARDCOVER_API_KEY || undefined,
  });
}
