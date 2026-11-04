// Translated pages and selections (SRS §20.5), kept per user so a page re-opened, or the same
// passage after a font change, isn't translated (and charged) again. One hash per reader, so
// turning translation consent off can delete everything of theirs with a single key.
export const PASSAGE_CACHE_TTL_SECONDS = 30 * 86_400;

export function passageCacheKey(userId: string): string {
  return `ai:passage-translations:${userId}`;
}
