import { PrismaClient } from '@prisma/client';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from '../lib/app-error';
import type { Platform } from '../platform';
import { scopeClient } from '../platform/scoped-prisma';

interface AccessTokenPayload {
  sub: string;
  email: string;
}

// Redis, BullMQ and S3 are reached only when first used, so a script or test that imports one service opens no
// connection it does not need.
/* eslint-disable @typescript-eslint/no-require-imports */
const s3 = () => require('../config/s3') as typeof import('../config/s3');
const redis = () => (require('../lib/queue') as typeof import('../lib/queue')).redisConnection;

let client: PrismaClient | null = null;

/** The standalone server: its own Postgres, Redis, S3 and sign-in. Each user has a personal workspace. */
export const standalonePlatform: Platform = {
  db: () => (client ??= scopeClient(new PrismaClient())),
  files: {
    async put(key, data, contentType) {
      const { s3Client, S3_BUCKET } = s3();
      await s3Client.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: data, ContentType: contentType }));
    },
    async get(key) {
      const { s3Client, S3_BUCKET } = s3();
      const object = await s3Client.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
      return object.Body ? Buffer.from(await object.Body.transformToByteArray()) : null;
    },
    async delete(key) {
      const { s3Client, S3_BUCKET } = s3();
      await s3Client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    },
    uploadUrl(key, contentType, expiresIn) {
      const { s3Client, S3_BUCKET } = s3();
      return getSignedUrl(s3Client, new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, ContentType: contentType }), { expiresIn });
    },
    downloadUrl(key, _contentType, expiresIn) {
      const { s3Client, S3_BUCKET } = s3();
      return getSignedUrl(s3Client, new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }), { expiresIn });
    },
    publicUrl: (key) => s3().publicUrlFor(key),
    // Standalone addresses are full URLs, which pass URL validation by themselves.
    isPublicUrl: () => false,
  },
  cache: {
    get: (key) => redis().get(key),
    async set(key, value, ttlSeconds) {
      await redis().set(key, value, 'EX', ttlSeconds);
    },
    async del(key) {
      await redis().del(key);
    },
  },
  jobs: {
    ocrBackfill: (editionId) =>
      (require('../modules/reader/ocr-backfill.worker') as typeof import('../modules/reader/ocr-backfill.worker')).enqueueOcrBackfill(editionId),
  },
  authenticate(req) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError('UNAUTHENTICATED', 'Missing or malformed Authorization header');
    }
    try {
      const payload = jwt.verify(header.slice('Bearer '.length), env.JWT_ACCESS_SECRET) as AccessTokenPayload;
      return { userId: payload.sub, workspaceId: payload.sub, email: payload.email };
    } catch {
      throw new AppError('UNAUTHENTICATED', 'Invalid or expired access token');
    }
  },
  catalogue: true,
  ocrOptions: {},
};
