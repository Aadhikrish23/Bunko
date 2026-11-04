// The in-app data-processing disclosure (SRS §38.5, T-077). Keep in step
// with docs/AI_DATA_POLICY.md — a material change there bumps the API's
// AI_POLICY_VERSION, which asks users to re-confirm.

export const SEMANTIC_SEARCH_DISCLOSURE =
  'Bunko turns your highlights, quotes, notes, and reviews into a private search index on Bunko’s own servers, so you can ' +
  'search them by meaning. Nothing is sent to an outside company. Turning this off deletes that index.';

export const GENERATIVE_DISCLOSURE =
  'Powers the Assistant chat and book summaries. When you send the Assistant a message, Bunko sends it, the last few ' +
  'messages, and a summary of your library (titles, reading status, shelves) to NVIDIA’s AI service; a book summary ' +
  'sends that book’s highlights, notes, and review there too. Data is sent only when you ask, and ' +
  'Bunko doesn’t store the replies. It also needs Search by meaning turned on.';

export const TRANSLATION_DISCLOSURE =
  'When you ask to translate the page you’re on, a passage you select, or a chapter of a book in your library, or ask ' +
  'the Assistant to summarize a chapter, Bunko sends that text to NVIDIA’s AI service. Text is sent only when you ask, ' +
  'a little at a time, never a whole book. Translations are saved for you alone and never shown to other readers; ' +
  'summaries aren’t saved. Turning this off deletes your saved translations.';
