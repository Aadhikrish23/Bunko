import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { JournalEntry, ReadingSession } from './types';

/**
 * Removes a reading session — a finished one logged by mistake, or an ACTIVE/PAUSED one being
 * cancelled outright (T-113). Its highlights and notes stay, unlinked.
 */
export function useDeleteSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api.delete(`/reading-sessions/${sessionId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['journal'] });
      queryClient.invalidateQueries({ queryKey: ['statistics'] });
      queryClient.invalidateQueries({ queryKey: ['open-session'] });
    },
  });
}

/** Edits an already-logged session's minutes/date/positions/reflection (T-113). */
export function useEditSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      sessionId,
      ...input
    }: {
      sessionId: string;
      endedAt?: string;
      minutes?: number;
      startPosition?: string | null;
      endPosition?: string | null;
      reflection?: string | null;
    }) => api.patch<ReadingSession>(`/reading-sessions/${sessionId}`, input),
    onSuccess: () => {
      for (const queryKey of [['journal'], ['statistics'], ['works']]) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

export function useJournal(filter: { workId?: string; page?: number } = {}) {
  return useQuery({
    queryKey: ['journal', filter],
    queryFn: () => api.getPaginated<JournalEntry>('/journal', { ...filter }),
  });
}
