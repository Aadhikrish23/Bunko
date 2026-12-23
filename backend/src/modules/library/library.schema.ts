import { z } from 'zod';
import { platform } from '../../platform';
import { bookDetailsShape, detailsPatchSchema } from './book-details';

const readingStatusEnum = z.enum(['WANT_TO_READ', 'READING', 'FINISHED', 'DID_NOT_FINISH']);

// A web address, or the address of a picture this Bunko stores itself.
const imageUrl = z.string().refine((value) => z.string().url().safeParse(value).success || platform().files.isPublicUrl(value), 'Invalid url');

// Two shapes: add an existing Work by id (used for "add this sibling
// from the series" — reusing the row rather than creating a duplicate
// with a matching title, which wouldn't dedupe the way externalId does),
// or the normal new-book/search-candidate shape. Both take an optional
// status and shelfId (T-119) so the reader's single "Add" submit sets
// both at creation instead of a follow-up PATCH /works/:id and a
// separate POST /shelves/:shelfId/works.
const addExistingWorkSchema = z
  .object({
    workId: z.string().uuid(),
    status: readingStatusEnum.optional(),
    // Only meaningful alongside status: 'FINISHED'; null means "don't know when" (SRS §18.2),
    // same as a follow-up PATCH /works/:id would default to for a book added as already read.
    finishedAt: z.coerce.date().nullable().optional(),
    shelfId: z.string().uuid().optional(),
  })
  .strict();

const newWorkSchema = z
  .object({
    title: z.string().min(1),
    authors: z.array(z.string().min(1)).default([]),
    seriesName: z.string().min(1).nullable().optional(),
    genres: z.array(z.string().min(1)).default([]),
    coverImageUrl: imageUrl.nullable().optional(),
    // Whether coverImageUrl came from a metadata-provider search result
    // (default) or the reader's own upload (T-109) -- never "generated",
    // which only the server's own background job sets.
    coverImageSource: z.enum(['metadata', 'upload']).optional(),
    // The reader's own spine photo (T-109); omit to let generation fill it
    // in later. Never sourced from metadata (no provider supplies one).
    spineImageUrl: imageUrl.nullable().optional(),
    // The reader's own back cover (T-134).
    backImageUrl: imageUrl.nullable().optional(),
    externalSource: z.string().min(1).nullable().optional(),
    externalId: z.string().min(1).nullable().optional(),
    description: z.string().nullable().optional(),
    originalLanguage: z.string().nullable().optional(),
    language: z.string().nullable().optional(),
    partsCount: z.number().int().min(0).nullable().optional(),
    chaptersCount: z.number().int().min(0).nullable().optional(),
    firstPublishYear: z.number().int().min(0).max(2200).nullable().optional(),
    pageCount: z.number().int().min(1).max(100_000).nullable().optional(),
    publisher: z.string().max(200).nullable().optional(),
    status: readingStatusEnum.optional(),
    finishedAt: z.coerce.date().nullable().optional(),
    shelfId: z.string().uuid().optional(),
    // A volume of a work, or a numbered book of a series.
    seriesPosition: bookDetailsShape.seriesPosition.optional(),
    volumeSet: bookDetailsShape.volumeSet.optional(),
  })
  .strict();

export const createWorkSchema = z.union([addExistingWorkSchema, newWorkSchema]);

export const updateWorkSchema = z
  .object({
    status: readingStatusEnum.optional(),
    // When it was finished (SRS §18.2). Null leaves it unknown ("read it years ago").
    finishedAt: z.coerce.date().nullable().optional(),
    // A reader's own cover/spine photo, added or replaced after the book
    // is already in their library (T-109) -- not just at creation time.
    // Null clears it back to automatic (metadata lookup / generation).
    coverImageUrl: imageUrl.nullable().optional(),
    spineImageUrl: imageUrl.nullable().optional(),
    backImageUrl: imageUrl.nullable().optional(),
    details: detailsPatchSchema.optional(),
    // Takes back a finish date from an earlier reading that was recorded by mistake.
    removeEarlierFinish: z.coerce.date().optional(),
  })
  .strict();

export const listWorksQuerySchema = z
  .object({
    status: readingStatusEnum.optional(),
    shelfId: z.string().uuid().optional(),
    q: z.string().min(1).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const workIdParamsSchema = z
  .object({
    workId: z.string().uuid(),
  })
  .strict();

export type CreateWorkInput = z.infer<typeof createWorkSchema>;
export type UpdateWorkInput = z.infer<typeof updateWorkSchema>;
export type ListWorksQuery = z.infer<typeof listWorksQuerySchema>;
