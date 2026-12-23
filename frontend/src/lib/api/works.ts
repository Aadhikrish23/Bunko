import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type PaginatedResult } from './client';
import type { BookDetailsPatch, ReadingStatus, Work } from './types';

export interface WorksFilter {
  status?: ReadingStatus;
  shelfId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export function useWorks(filter: WorksFilter = {}) {
  return useQuery({
    queryKey: ['works', filter],
    queryFn: () => api.getPaginated<Work>('/works', { ...filter }),
    placeholderData: (previous) => previous as PaginatedResult<Work> | undefined,
  });
}

const PAGE = 100;

/** Every book in the library (or matching the filter), however many: the shelves and pickers need them all. */
export function useAllWorks(filter: Omit<WorksFilter, 'page' | 'pageSize'> = {}) {
  return useQuery({
    queryKey: ['works', { ...filter, all: true }],
    queryFn: async (): Promise<PaginatedResult<Work>> => {
      const first = await api.getPaginated<Work>('/works', { ...filter, page: 1, pageSize: PAGE });
      const pages = Math.ceil(first.total / PAGE);
      const rest = await Promise.all(
        Array.from({ length: Math.max(0, pages - 1) }, (_, i) => api.getPaginated<Work>('/works', { ...filter, page: i + 2, pageSize: PAGE })),
      );
      return { ...first, items: [first, ...rest].flatMap((page) => page.items) };
    },
    placeholderData: (previous) => previous,
  });
}

export function useWork(workId: string | undefined) {
  return useQuery({
    queryKey: ['works', workId],
    queryFn: () => api.get<Work>(`/works/${workId}`),
    enabled: Boolean(workId),
  });
}

export type CreateWorkInput =
  | { workId: string; status?: ReadingStatus; finishedAt?: string | null; shelfId?: string }
  | {
      title: string;
      authors?: string[];
      seriesName?: string | null;
      genres?: string[];
      coverImageUrl?: string | null;
      /** Defaults to 'metadata'; pass 'upload' when coverImageUrl is the reader's own upload (T-109). */
      coverImageSource?: 'metadata' | 'upload';
      /** The reader's own spine photo (T-109); omit to let generation fill it in later. */
      spineImageUrl?: string | null;
      backImageUrl?: string | null;
      externalSource?: string | null;
      externalId?: string | null;
      description?: string | null;
      originalLanguage?: string | null;
      language?: string | null;
      partsCount?: number | null;
      chaptersCount?: number | null;
      /** What the catalogue entry states, kept with the book for its page. */
      firstPublishYear?: number | null;
      pageCount?: number | null;
      publisher?: string | null;
      /** Set at creation (T-119) instead of a follow-up PATCH /works/:id. */
      status?: ReadingStatus;
      /** Only meaningful with status: 'FINISHED'; null means "don't know when" (SRS §18.2). */
      finishedAt?: string | null;
      seriesPosition?: number;
      volumeSet?: boolean;
      /** Puts the book straight on this shelf at creation (T-119/T-115); exclusive — one shelf. */
      shelfId?: string;
    };

export function useCreateWork() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkInput) => api.post<Work>('/works', input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['works'] });
      // A book added without one gets its cover found on the server a few
      // seconds later (library.service.ts fillCoverInBackground); nothing
      // pushes that update to the client, so without this the library grid
      // kept showing the placeholder until the reader happened to revisit
      // the page later, even though the book's own page already had the
      // real cover by then (R5-08).
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ['works'] }), 6_000);
    },
  });
}

export function useUpdateWorkStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    // finishedAt: a chosen date, or null for "read it long ago, don't know when" (R4-05).
    mutationFn: ({ workId, status, finishedAt, removeEarlierFinish }: { workId: string; status?: ReadingStatus; finishedAt?: string | null; removeEarlierFinish?: string }) =>
      api.patch<Work>(`/works/${workId}`, {
        ...(status ? { status } : {}),
        ...(finishedAt !== undefined ? { finishedAt } : {}),
        ...(removeEarlierFinish ? { removeEarlierFinish } : {}),
      }),
    // Show the new status at once; the server catches up (and wins) a moment later.
    onMutate: async ({ workId, status, finishedAt }) => {
      await queryClient.cancelQueries({ queryKey: ['works', workId] });
      const previous = queryClient.getQueryData<Work>(['works', workId]);
      if (previous) {
        queryClient.setQueryData<Work>(['works', workId], {
          ...previous,
          ...(status ? { status } : {}),
          ...(finishedAt !== undefined ? { finishedAt } : {}),
        });
      }
      return { previous };
    },
    onError: (_err, variables, context) => {
      if (context?.previous) queryClient.setQueryData(['works', variables.workId], context.previous);
    },
    onSettled: (_data, _err, variables) => {
      queryClient.invalidateQueries({ queryKey: ['works'] });
      queryClient.invalidateQueries({ queryKey: ['works', variables.workId] });
    },
  });
}

/** Replacing or clearing a book's cover/spine photo after it's already in the library (T-109). */
export function useUpdateWorkCover() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ workId, ...photos }: { workId: string; coverImageUrl?: string | null; spineImageUrl?: string | null; backImageUrl?: string | null }) =>
      api.patch<Work>(`/works/${workId}`, photos),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['works'] });
      queryClient.invalidateQueries({ queryKey: ['works', variables.workId] });
    },
  });
}

export function useUpdateDetails() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ workId, details }: { workId: string; details: BookDetailsPatch }) => api.patch<Work>(`/works/${workId}`, { details }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['works'] }),
  });
}

export function useDeleteWork() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (workId: string) => api.delete(`/works/${workId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['works'] });
    },
  });
}

export function useDeleteEdition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (editionId: string) => api.delete(`/editions/${editionId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['works'] }),
  });
}
