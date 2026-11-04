import { z } from 'zod';
import { TRANSLATION_LANGUAGE_CODES } from './translation-languages';

export const consentSchema = z
  .object({
    semanticSearch: z.boolean(),
    generative: z.boolean(),
    translation: z.boolean(),
  })
  .strict()
  .refine((input) => !input.generative || input.semanticSearch, {
    message: 'Generated insights retrieve your notes through semantic search, so it must be on too',
    path: ['generative'],
  });

export const searchQuerySchema = z.object({ q: z.string().trim().min(1).max(200) }).strict();
export const askSchema = z.object({ question: z.string().trim().min(1).max(1_000) }).strict();
export const workIdParamsSchema = z.object({ workId: z.string().uuid() }).strict();

export const editionIdParamsSchema = z.object({ editionId: z.string().uuid() }).strict();
export const translateSchema = z
  .object({
    structuralId: z.string().min(1).max(500),
    targetLanguage: z.enum(TRANSLATION_LANGUAGE_CODES),
  })
  .strict();
// A page or a selection, not a chapter (SRS §20.5): short enough to come back in seconds.
export const MAX_PASSAGE_CHARS = 3_000;
export const translatePassageSchema = z
  .object({
    text: z.string().trim().min(1).max(MAX_PASSAGE_CHARS),
    targetLanguage: z.enum(TRANSLATION_LANGUAGE_CODES),
  })
  .strict();
export const translationsQuerySchema = z.object({ targetLanguage: z.enum(TRANSLATION_LANGUAGE_CODES).optional() }).strict();

export type ConsentInput = z.infer<typeof consentSchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type AskInput = z.infer<typeof askSchema>;
export type TranslateInput = z.infer<typeof translateSchema>;
export type TranslatePassageInput = z.infer<typeof translatePassageSchema>;
export type TranslationsQuery = z.infer<typeof translationsQuerySchema>;
