import { z } from 'zod';

// What a reader can correct about a book. Kept on their own copy (UserWork.details), never written to the
// shared Work row: another reader of the same catalogue book sees no change.
export const bookDetailsShape = {
  title: z.string().trim().min(1).max(300),
  authors: z.array(z.string().trim().min(1).max(200)).max(20),
  description: z.string().max(5000),
  pageCount: z.number().int().min(1).max(100_000),
  publisher: z.string().trim().min(1).max(200),
  firstPublishYear: z.number().int().min(0).max(2200),
  seriesName: z.string().trim().min(1).max(300),
  seriesPosition: z.number().int().min(1).max(999),
  // The series is one work printed in volumes ("Velpari, Volume 1 and 2"), shown as one book with parts.
  volumeSet: z.boolean(),
};

/** A change to them: only the fields sent are touched, and null goes back to what the catalogue said. */
export const detailsPatchSchema = z
  .object(
    Object.fromEntries(Object.entries(bookDetailsShape).map(([key, type]) => [key, type.nullable().optional()])) as {
      [K in keyof typeof bookDetailsShape]: z.ZodOptional<z.ZodNullable<(typeof bookDetailsShape)[K]>>;
    },
  )
  .strict();

export type BookDetails = Partial<z.infer<z.ZodObject<typeof bookDetailsShape>>>;
export type BookDetailsPatch = z.infer<typeof detailsPatchSchema>;

export function detailsOf(stored: unknown): BookDetails {
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as BookDetails) : {};
}

export function patchDetails(stored: unknown, patch: BookDetailsPatch): BookDetails {
  const next: Record<string, unknown> = { ...detailsOf(stored) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return next as BookDetails;
}

/** The title this reader knows the book by. */
export const shownTitle = (title: string, stored: unknown): string => detailsOf(stored).title ?? title;
