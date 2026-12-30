import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { useDebouncedValue } from '../use-debounced-callback';
import type { MetadataCandidate } from './types';

/** How long typing pauses before the catalogues are asked: the same in the top bar and in the Add dialog. */
export const CATALOGUE_SEARCH_DEBOUNCE_MS = 500;

/**
 * The one catalogue search both search boxes use: the same pause, the same trimming, the same request. `lang` is the
 * Add dialog's language choice (the top bar has none). `typed` is what has settled, `pending` is true while it hasn't.
 */
export function useCatalogueSearch(raw: string, lang?: string) {
  const typed = useDebouncedValue(raw.trim(), CATALOGUE_SEARCH_DEBOUNCE_MS);
  const search = useMetadataSearch(typed, lang);
  return { typed, search, pending: typed !== raw.trim() };
}

export function useMetadataSearch(query: string, lang?: string) {
  return useQuery({
    queryKey: ['metadata-search', query, lang],
    queryFn: () => api.get<MetadataCandidate[]>('/metadata/search', { q: query, ...(lang && lang !== 'all' ? { lang } : {}) }),
    enabled: query.trim().length > 0,
    // The server has already retried the catalogues; asking again only keeps the reader waiting.
    retry: false,
  });
}
