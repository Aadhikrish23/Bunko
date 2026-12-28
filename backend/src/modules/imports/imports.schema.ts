import { z } from 'zod';

// The file's text, read in the browser: a Goodreads library export is a few hundred KB at most.
const fileText = z.string().min(1).max(8_000_000);

export const goodreadsSchema = z.object({ csv: fileText, commit: z.boolean().default(false) }).strict();

export const kindleSchema = z
  .object({
    clippings: fileText,
    commit: z.boolean().default(false),
    // Highlights of a book that is not in the library yet: add the book (true) or leave those highlights out (false).
    addMissingBooks: z.boolean().default(false),
  })
  .strict();

export type GoodreadsInput = z.infer<typeof goodreadsSchema>;
export type KindleInput = z.infer<typeof kindleSchema>;
