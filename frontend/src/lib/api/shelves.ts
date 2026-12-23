import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type { Shelf } from './types';

export function useShelves() {
  return useQuery({
    queryKey: ['shelves'],
    queryFn: () => api.get<Shelf[]>('/shelves'),
  });
}

export function useCreateShelf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.post<Shelf>('/shelves', { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shelves'] }),
  });
}

export function useRenameShelf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ shelfId, name }: { shelfId: string; name: string }) => api.patch<Shelf>(`/shelves/${shelfId}`, { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shelves'] }),
  });
}

export function useDeleteShelf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (shelfId: string) => api.delete(`/shelves/${shelfId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shelves'] }),
  });
}

/** The shelf a book is already on, read off a 409 from assigning it to a different one (T-115). */
export interface ShelfMoveConflict {
  shelfId: string;
  shelfName: string;
}

export function conflictFromError(err: unknown): ShelfMoveConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const shelfId = err.details?.find((d) => d.field === 'shelfId')?.issue;
  const shelfName = err.details?.find((d) => d.field === 'shelfName')?.issue;
  return shelfId && shelfName ? { shelfId, shelfName } : null;
}

export function useAssignWorkToShelf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ shelfId, workId, confirmMove }: { shelfId: string; workId: string; confirmMove?: boolean }) =>
      api.post(`/shelves/${shelfId}/works`, { workId, confirmMove }),
    // A book already on a different shelf is an expected 409 (T-115), not a
    // transient failure — only retry genuine server/network errors.
    retry: (failureCount, error) => failureCount < 1 && !(error instanceof ApiError && error.status < 500),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['works'] }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['shelves'] }),
  });
}

export function useRemoveWorkFromShelf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ shelfId, workId }: { shelfId: string; workId: string }) =>
      api.delete(`/shelves/${shelfId}/works/${workId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['works'] }),
  });
}

export interface ShelfArrangement {
  tabKey: string;
  workIds: string[];
}

// A reader's drag-reorder of one Shelves view, synced so it follows the
// account across devices — localStorage (shelf-order.ts) stays as the
// instant-write optimistic cache in front of this. `enabled: false` for a
// synthetic view with no server-side arrangement to fetch (the Shelves
// page's "Unshelved" row, T-116) — it stays local-only (shelf-order.ts).
export function useShelfArrangement(tabKey: string, enabled = true) {
  return useQuery({
    queryKey: ['shelf-arrangement', tabKey],
    queryFn: () => api.get<ShelfArrangement>(`/shelves/arrangement/${encodeURIComponent(tabKey)}`),
    enabled,
  });
}

export function useSaveShelfArrangement() {
  return useMutation({
    mutationFn: ({ tabKey, workIds }: ShelfArrangement) =>
      api.put<ShelfArrangement>(`/shelves/arrangement/${encodeURIComponent(tabKey)}`, { workIds }),
  });
}
