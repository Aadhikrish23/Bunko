import { host } from '../host';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { AiExcerpt, AiStatus, AiSummary, ChapterTranslation } from './types';

export function useAiStatus() {
  return useQuery({ queryKey: ['ai-status'], queryFn: () => api.get<AiStatus>('/ai/status'), enabled: !host.hosted });
}

export function useSetAiConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (consent: { semanticSearch: boolean; generative: boolean; translation: boolean }) =>
      api.put<AiStatus>('/ai/consent', consent),
    onSuccess: (status) => queryClient.setQueryData(['ai-status'], status),
  });
}

export function useAiSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ['ai-search', q],
    queryFn: () => api.get<{ results: AiExcerpt[] }>('/ai/search', { q }),
    enabled: enabled && q.trim().length > 0,
    retry: false,
  });
}

// Generation costs money and sends data to the provider, so it only ever
// runs on an explicit action — mutations, never auto-fetching queries.
export function useWorkSummary(workId: string) {
  return useMutation({ mutationFn: () => api.post<AiSummary>(`/ai/works/${workId}/summary`) });
}

const TRANSLATION_POLL_MS = 3_000;

// The caller's translations of one edition into one language. Polls while
// any is still being translated, and stops once all have settled.
export function useTranslations(editionId: string | undefined, targetLanguage: string | null) {
  return useQuery({
    queryKey: ['translations', editionId, targetLanguage],
    queryFn: () =>
      api.get<ChapterTranslation[]>(`/ai/editions/${editionId}/translations`, { targetLanguage: targetLanguage! }),
    enabled: Boolean(!host.hosted && editionId && targetLanguage),
    refetchInterval: (query) =>
      query.state.data?.some((translation) => translation.status === 'PENDING') ? TRANSLATION_POLL_MS : false,
    retry: false,
  });
}

// Sends the chapter's text to the provider, so only on an explicit action.
export function useRequestTranslation(editionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { structuralId: string; targetLanguage: string }) =>
      api.post<ChapterTranslation>(`/ai/editions/${editionId}/translations`, input),
    onSuccess: (_translation, input) =>
      queryClient.invalidateQueries({ queryKey: ['translations', editionId, input.targetLanguage] }),
  });
}

export interface PassageTranslation {
  text: string;
  targetLanguage: string;
  cached: boolean;
  generated: true;
}

// A page or a selection (SRS §20.5): answered in the request, and kept for this reader so asking
// again for the same text is free. Sends the text to the provider, so only on an explicit action.
export function useTranslatePassage(editionId: string | undefined) {
  return useMutation({
    mutationFn: (input: { text: string; targetLanguage: string }) =>
      api.post<PassageTranslation>(`/ai/editions/${editionId}/translate-passage`, input),
  });
}

// The page or two-page spread on screen: each page goes as its own request (a spread can be more
// than one request's limit), all at once, and comes back as one text.
export function useTranslatePages(editionId: string | undefined) {
  return useMutation({
    mutationFn: async (input: { texts: string[]; targetLanguage: string }) => {
      const results = await Promise.all(
        input.texts.map((text) =>
          api.post<PassageTranslation>(`/ai/editions/${editionId}/translate-passage`, { text, targetLanguage: input.targetLanguage }),
        ),
      );
      return { text: results.map((r) => r.text).join('\n\n'), targetLanguage: input.targetLanguage };
    },
  });
}
