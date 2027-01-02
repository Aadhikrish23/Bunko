import { z } from 'zod';

// The settings Bunko runs on. Nothing is read from the process here: the standalone server fills them from its
// environment (standalone/bootstrap.ts) and the Hina module from the config Hina gives it.
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  S3_ENDPOINT: z.string().min(1),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('30d'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  USER_STORAGE_QUOTA_BYTES: z.coerce.number().default(2_147_483_648),
  // Cover photos/generated art (T-108) — a much smaller allowance than
  // digital book files, and tracked separately.
  USER_IMAGE_QUOTA_BYTES: z.coerce.number().default(52_428_800),
  // Base URL images are served back from (bucket + the public covers/
  // prefix must allow anonymous reads there — ARCHITECTURE.md §8).
  // Defaults to S3_ENDPOINT for local MinIO; set to a CDN/public host in
  // production.
  S3_PUBLIC_URL_BASE: z.string().optional(),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().default(5),
  SESSION_GRACE_WINDOW_MINUTES: z.coerce.number().default(15),
  MAPPING_CONFIDENCE_THRESHOLD: z.coerce.number().default(0.6),
  GOOGLE_BOOKS_API_KEY: z.string().optional(),
  HARDCOVER_API_KEY: z.string().optional(),
  // Phase 10 AI layer (ARCHITECTURE.md §8). Unset = AI features report
  // "unavailable" rather than failing.
  // "off" switches it off even when .env sets it (Windows drops empty variables, so empty can't say that).
  AI_SERVICE_URL: z.preprocess((v) => (v === 'off' ? undefined : v || undefined), z.string().url().optional()),
  AI_SERVICE_TOKEN: z.string().min(16).optional(),
  AI_DAILY_GENERATION_LIMIT: z.coerce.number().int().min(0).default(30),
  // Phase 11: characters of book text a user can have translated per day.
  AI_DAILY_TRANSLATION_CHARS: z.coerce.number().int().min(0).default(200_000),
  // NVIDIA-generated spine/cover art (Phase 13, T-109). Shares the same key
  // as the assistant's own NVIDIA client (modules/assistant/config/AIConfig.ts
  // reads it directly from process.env; this module reads it through the
  // central schema since it already uses env.ts elsewhere) -- image
  // generation lives on a different host/path than chat completions.
  NVIDIA_API_KEY: z.string().optional(),
  NVIDIA_IMAGE_BASE_URL: z.string().default('https://ai.api.nvidia.com/v1/genai'),
  // Empty turns generated spine art off: NVIDIA withdrew flux.1-schnell (HTTP 410), and spines are drawn from the
  // cover's colour without it.
  NVIDIA_IMAGE_MODEL: z.string().default(''),
  // Gemini (T-173): the assistant's model. Unset = the NVIDIA model, as before.
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.1-flash-lite'),
  // Book search over the open web (T-174): Tavily finds pages, a model lists the books on them. Free plan: 1,000 searches a month.
  TAVILY_API_KEY: z.string().optional(),
  WEB_SEARCH_DAILY_CAP: z.coerce.number().int().min(0).default(30),
  // "Get a copy" links on a book page (T-161). Both optional: without them the links work, they just earn nothing.
  AMAZON_ASSOCIATE_TAG: z.string().optional(),
  AMAZON_STORE_DOMAIN: z.string().default('www.amazon.com'),
  BOOKSHOP_AFFILIATE_ID: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let current: Partial<Env> | null = null;

export function setEnv(values: Partial<Env>): void {
  current = values;
}

export const env = new Proxy({} as Env, {
  get(_target, property) {
    if (!current) throw new Error(`Setting ${String(property)} was read before Bunko was configured`);
    return current[property as keyof Env];
  },
  // A setting can be changed at run time (tests give a provider a key, then put the old value back).
  set(_target, property, value) {
    if (!current) throw new Error(`Setting ${String(property)} was written before Bunko was configured`);
    (current as Record<string | symbol, unknown>)[property] = value;
    return true;
  },
});
