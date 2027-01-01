import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';

/**
 * Everything Bunko's services need from whatever is running them. The standalone server provides it from its own
 * Postgres, Redis and S3 (standalone/platform.ts); the Hina module provides it from `ctx` (hina/platform.ts).
 * Services never ask which one they are running on.
 */
export interface Platform {
  /** The database client for the current scope. */
  db(): PrismaClient;
  files: ObjectStore;
  cache: ShortStore;
  jobs: { ocrBackfill(editionId: string): Promise<void> };
  /** Who is calling; throws a 401 when nobody is signed in. */
  authenticate(req: Request): { userId: string; workspaceId: string; email: string; displayName?: string };
  /** Whether outside book catalogues may be asked. */
  catalogue: boolean;
  /** Extra options for the OCR engine. */
  ocrOptions: Record<string, unknown>;
}

export interface ObjectStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** A short-lived address the browser can PUT the file to. */
  uploadUrl(key: string, contentType: string, expiresInSeconds: number, maxBytes: number): Promise<string>;
  /** Whether this is an address this store itself hands out from publicUrl. */
  isPublicUrl(value: string): boolean;
  /** A short-lived address the browser can GET the file from. */
  downloadUrl(key: string, contentType: string, expiresInSeconds: number): Promise<string>;
  /** The stable address of a file under the public covers/ prefix. */
  publicUrl(key: string): string;
}

export interface ShortStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

let current: Platform | null = null;

export function setPlatform(next: Platform): void {
  current = next;
}

export function platform(): Platform {
  if (!current) throw new Error('Bunko has no platform: start it through standalone/bootstrap or createModule');
  return current;
}
