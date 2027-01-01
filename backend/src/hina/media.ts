import { randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { ObjectStore, ShortStore } from '../platform';
import type { ModuleContext } from './contract';

// Files on Hina. Hina's file store has no signed addresses, so Bunko hands out its own: a random token that
// lets one browser send or fetch one file for a few minutes. Pictures under covers/ are served like the
// standalone app serves them: to anyone who has the (random) name.

export const MEDIA_BASE = '/m/bunko';

/** Covers from these services are fetched through Bunko, because Hina's pages may not load them directly. */
const REMOTE_HOSTS = [
  /^covers\.openlibrary\.org$/,
  /^books\.google\.com$/,
  /^books\.googleusercontent\.com$/,
  /^inventaire\.io$/,
  /^assets\.hardcover\.app$/,
  /^archive\.org$/,
  /^[a-z0-9-]+\.us\.archive\.org$/,
];
const MAX_REMOTE_BYTES = 5 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export function isRemoteCover(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && REMOTE_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const REMOTE_PREFIX = `${MEDIA_BASE}/media/remote?u=`;
const PICTURE_KEYS = /(ImageUrl|coverUrl)$/;

function mapPictures(value: unknown, map: (url: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => mapPictures(item, map));
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      typeof item === 'string' && PICTURE_KEYS.test(key) ? map(item) : mapPictures(item, map),
    ]),
  );
}

/** Addresses of outside covers as Hina's screens should use them, and back again for what they send in. */
export const toProxied = (value: unknown) =>
  mapPictures(value, (url) => (isRemoteCover(url) ? `${REMOTE_PREFIX}${encodeURIComponent(url)}` : url));
export const fromProxied = (value: unknown) =>
  mapPictures(value, (url) => (url.startsWith(REMOTE_PREFIX) ? decodeURIComponent(url.slice(REMOTE_PREFIX.length)) : url));

interface Grant {
  key: string;
  contentType: string;
  maxBytes: number;
}

export function hinaFiles(files: ModuleContext['files'], cache: ShortStore): { store: ObjectStore; router: Router } {
  const grant = async (kind: 'put' | 'get', value: Grant, ttl: number) => {
    const token = randomBytes(24).toString('base64url');
    await cache.set(`grant:${kind}:${token}`, JSON.stringify(value), ttl);
    return `${MEDIA_BASE}/media/${kind}/${token}`;
  };
  const granted = async (kind: 'put' | 'get', req: Request): Promise<Grant | null> => {
    const raw = await cache.get(`grant:${kind}:${req.params.token}`);
    return raw ? (JSON.parse(raw) as Grant) : null;
  };

  const store: ObjectStore = {
    put: (key, data, contentType) => files.put(key, data, contentType),
    delete: (key) => files.delete(key),
    async get(key) {
      const data = await files.get(key);
      return data ? Buffer.from(data) : null;
    },
    uploadUrl: (key, contentType, ttl, maxBytes) => grant('put', { key, contentType, maxBytes }, ttl),
    downloadUrl: (key, contentType, ttl) => grant('get', { key, contentType, maxBytes: 0 }, ttl),
    publicUrl: (key) => `${MEDIA_BASE}/media/public/${key}`,
    isPublicUrl: (value) => /^\/m\/bunko\/media\/public\/covers\/[\w-]+(\/[\w-]+)*\.(jpg|jpeg|png|webp)$/.test(value),
  };

  const send = (res: Response, data: Uint8Array, contentType: string, cacheControl: string) => {
    res.setHeader('content-type', contentType);
    res.setHeader('cache-control', cacheControl);
    res.setHeader('x-content-type-options', 'nosniff');
    res.end(Buffer.from(data));
  };
  const missing = (res: Response) => {
    res.statusCode = 404;
    res.end();
  };

  const router = Router();

  router.put('/media/put/:token', (req, res, next) => {
    void (async () => {
      const allowed = await granted('put', req);
      if (!allowed) return missing(res);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > allowed.maxBytes) {
          res.statusCode = 413;
          return res.end();
        }
        chunks.push(chunk as Buffer);
      }
      // The type is checked from the bytes when the upload is confirmed, as in the standalone app.
      await files.put(allowed.key, Buffer.concat(chunks), allowed.contentType);
      res.statusCode = 200;
      res.end();
    })().catch(next);
  });

  router.get('/media/get/:token', (req, res, next) => {
    void (async () => {
      const allowed = await granted('get', req);
      const data = allowed ? await files.get(allowed.key) : null;
      if (!allowed || !data) return missing(res);
      send(res, data, allowed.contentType, 'private, no-store');
    })().catch(next);
  });

  router.get('/media/public/*', (req, res, next) => {
    void (async () => {
      const key = String((req.params as Record<string, string>)[0]);
      if (!store.isPublicUrl(`${MEDIA_BASE}/media/public/${key}`)) return missing(res);
      const data = await files.get(key);
      if (!data) return missing(res);
      send(res, data, CONTENT_TYPES[key.slice(key.lastIndexOf('.') + 1)] ?? 'application/octet-stream', 'public, max-age=86400');
    })().catch(next);
  });

  router.get('/media/remote', (req, res, next) => {
    void (async () => {
      let url = String(req.query.u ?? '');
      // Redirects are followed by hand so that every hop is checked against the allowed hosts.
      for (let hop = 0; hop < 4; hop += 1) {
        if (!isRemoteCover(url)) return missing(res);
        const response = await fetch(url.replace(/^http:/, 'https:'), { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(() => null);
        const location = response?.headers.get('location');
        if (response && response.status >= 300 && response.status < 400 && location) {
          url = new URL(location, url).toString();
          continue;
        }
        const type = response?.headers.get('content-type') ?? '';
        if (!response?.ok || !/^image\/(jpeg|png|webp|gif)/.test(type)) return missing(res);
        if (Number(response.headers.get('content-length') ?? 0) > MAX_REMOTE_BYTES) return missing(res);
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length > MAX_REMOTE_BYTES) return missing(res);
        return send(res, data, type, 'public, max-age=86400');
      }
      missing(res);
    })().catch(next);
  });

  return { store, router };
}
