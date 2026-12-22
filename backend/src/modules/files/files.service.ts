import { createHash, randomUUID } from 'crypto';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../lib/app-error';
import { sniffMimeType } from '../../lib/sniff-mime-type';
import { platform } from '../../platform';
import { workspaceOf } from '../../platform/scope';
import type { RequestUploadUrlInput } from './files.schema';

// Signed URLs are time-limited (T-024) — the pending-upload record we
// need between upload-url and confirm (to know the declared filename,
// since /files/:id/confirm takes no body) shares the same TTL in Redis,
// so an expired signed URL and an expired "pending" record go stale
// together.
const UPLOAD_URL_EXPIRY_SECONDS = 900;

const ALLOWED_MIME_TYPES = new Set(['application/epub+zip', 'application/pdf']);

interface PendingUpload {
  userId: string;
  fileName: string;
  mimeType: string;
  storageKey: string;
}

function pendingUploadKey(fileId: string): string {
  return `pending-upload:${fileId}`;
}

export interface UploadUrlDto {
  fileId: string;
  uploadUrl: string;
}

export async function requestUploadUrl(userId: string, input: RequestUploadUrlInput): Promise<UploadUrlDto> {
  if (!ALLOWED_MIME_TYPES.has(input.mimeType)) {
    throw new AppError('UNSUPPORTED_FILE', 'Only EPUB and PDF files are supported');
  }

  const usage = await prisma.digitalFile.aggregate({
    _sum: { sizeBytes: true },
    where: { copy: { userId } },
  });
  const usedBytes = usage._sum.sizeBytes ?? 0;
  if (usedBytes + input.sizeBytes > env.USER_STORAGE_QUOTA_BYTES) {
    throw new AppError('FILE_TOO_LARGE', 'This upload would exceed your storage quota');
  }

  const fileId = randomUUID();
  const storageKey = `digital-files/${userId}/${fileId}`;

  const uploadUrl = await platform().files.uploadUrl(storageKey, input.mimeType, UPLOAD_URL_EXPIRY_SECONDS, input.sizeBytes);

  const pending: PendingUpload = { userId, fileName: input.fileName, mimeType: input.mimeType, storageKey };
  await platform().cache.set(pendingUploadKey(fileId), JSON.stringify(pending), UPLOAD_URL_EXPIRY_SECONDS);

  return { fileId, uploadUrl };
}

export interface DigitalFileDto {
  id: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
}

export async function confirmUpload(userId: string, fileId: string): Promise<DigitalFileDto> {
  const raw = await platform().cache.get(pendingUploadKey(fileId));
  if (!raw) {
    throw new AppError('NOT_FOUND', 'Upload not found or has expired');
  }

  const pending = JSON.parse(raw) as PendingUpload;
  if (pending.userId !== userId) {
    throw new AppError('NOT_FOUND', 'Upload not found or has expired');
  }

  const buffer = await platform().files.get(pending.storageKey);
  if (!buffer) {
    throw new AppError('UNSUPPORTED_FILE', 'Uploaded file is empty');
  }

  const sniffedType = sniffMimeType(buffer);
  if (!sniffedType || sniffedType !== pending.mimeType) {
    throw new AppError('UNSUPPORTED_FILE', 'File content does not match its declared type');
  }

  const checksum = createHash('sha256').update(buffer).digest('hex');

  // Dedup per user (DATA_MODEL.md §7): reuse an existing DigitalFile with
  // the same checksum rather than storing a duplicate blob.
  const existing = await prisma.digitalFile.findFirst({ where: { checksum, copy: { userId } } });
  if (existing) {
    await platform().cache.del(pendingUploadKey(fileId));
    return {
      id: existing.id,
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
      checksum: existing.checksum,
    };
  }

  const digitalFile = await prisma.digitalFile.create({
    data: {
      workspaceId: workspaceOf(userId),
      storageKey: pending.storageKey,
      originalName: pending.fileName,
      mimeType: sniffedType,
      sizeBytes: buffer.byteLength,
      checksum,
    },
  });

  await platform().cache.del(pendingUploadKey(fileId));

  return {
    id: digitalFile.id,
    mimeType: digitalFile.mimeType,
    sizeBytes: digitalFile.sizeBytes,
    checksum: digitalFile.checksum,
  };
}
