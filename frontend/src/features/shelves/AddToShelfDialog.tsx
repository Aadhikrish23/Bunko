import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Modal } from '../../components/ui/Modal';
import { Spinner } from '../../components/ui/Spinner';
import { useMetadataSearch } from '../../lib/api/metadata';
import { useAssignWorkToShelf, useShelves } from '../../lib/api/shelves';
import type { MetadataCandidate, Work } from '../../lib/api/types';
import { useCreateWork } from '../../lib/api/works';
import { errorMessage } from '../../lib/error-message';
import { useDebouncedValue } from '../../lib/use-debounced-callback';
import { BookCover } from '../library/BookCover';
import { CandidateRow } from '../library/CandidateRow';

/**
 * Put a book on a shelf (R2-24) — one search box, two sections underneath: books already in the
 * library (local filter, multi-select) and books it isn't (Bunko's metadata providers, T-118);
 * picking one of those creates it and shelves it in the same step. A book already on a
 * different shelf is shown as such — picking it (from either section) moves it here (T-115).
 */
export function AddToShelfDialog({
  shelfId,
  shelfName,
  works,
  onClose,
  onAddedExternal,
}: {
  shelfId: string;
  shelfName: string;
  works: Work[];
  onClose: () => void;
  /** A not-yet-owned book was created and shelved here — lets the page confirm it (R11-12). */
  onAddedExternal?: (workId: string, title: string) => void;
}) {
  const assign = useAssignWorkToShelf();
  const createWork = useCreateWork();
  const shelves = useShelves();
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 350);
  const search = useMetadataSearch(debouncedQuery);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [addingExternalId, setAddingExternalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shelfNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of shelves.data ?? []) map.set(s.id, s.name);
    return map;
  }, [shelves.data]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return works
      .filter((w) => !w.shelfIds.includes(shelfId))
      .filter((w) => !q || w.title.toLowerCase().includes(q) || w.authors.some((a) => a.toLowerCase().includes(q)))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [works, shelfId, query]);

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleAdd() {
    setSaving(true);
    setError(null);
    // A book can only be on one shelf at a time (T-115) — picking it here, with the shelf
    // it's already on shown right on its row, is the confirmation to move it.
    const results = await Promise.allSettled(
      Array.from(chosen).map((workId) => assign.mutateAsync({ shelfId, workId, confirmMove: true })),
    );
    setSaving(false);
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      setError(errorMessage(failed.reason, 'Some books could not be added.'));
      return;
    }
    onClose();
  }

  // A book not in the library yet: create it, then shelve it — one tap, one step, no new work
  // can already be on a shelf, so there's nothing to confirm a move on.
  async function handleAddExternal(candidate: MetadataCandidate) {
    setError(null);
    setAddingExternalId(`${candidate.externalSource}-${candidate.externalId}`);
    try {
      const work = await createWork.mutateAsync({
        title: candidate.title,
        authors: candidate.authors,
        coverImageUrl: candidate.coverImageUrl,
        externalSource: candidate.externalSource,
        externalId: candidate.externalId,
        description: candidate.description ?? null,
        originalLanguage: candidate.originalLanguage || null,
        language: candidate.language || candidate.originalLanguage || 'English',
        partsCount: candidate.partsCount ?? null,
        chaptersCount: candidate.chaptersCount ?? null,
        seriesName: candidate.seriesName || null,
      });
      await assign.mutateAsync({ shelfId, workId: work.id });
      // Anything already ticked in "In your library" comes along rather than being silently
      // dropped by this click (R12-03).
      await Promise.all(
        Array.from(chosen).map((workId) => assign.mutateAsync({ shelfId, workId, confirmMove: true })),
      );
      onAddedExternal?.(work.id, work.title);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not add this book.'));
    } finally {
      setAddingExternalId(null);
    }
  }

  const everyBookIsOnIt = works.length > 0 && works.every((w) => w.shelfIds.includes(shelfId));

  return (
    <Modal title={`Search book for ${shelfName}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {error && <ErrorBanner message={error} />}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-paper-400" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title or author…"
            aria-label="Search book"
            className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 py-2 pl-9 pr-3 text-sm text-paper-900 placeholder:text-paper-400"
          />
        </div>

        <div className="flex max-h-96 flex-col gap-4 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-paper-600">In your library</h3>
            {everyBookIsOnIt ? (
              <p className="py-2 text-sm text-paper-700">Every book in your library is already on this shelf.</p>
            ) : works.length === 0 ? (
              <p className="py-2 text-sm text-paper-700">Your library is empty — search below to find a book.</p>
            ) : candidates.length === 0 ? (
              <p className="py-2 text-sm text-paper-700">No books in your library match.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {candidates.map((work) => (
                  <li key={work.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-md p-1.5 hover:bg-paper-100">
                      <input
                        type="checkbox"
                        checked={chosen.has(work.id)}
                        onChange={() => toggle(work.id)}
                        className="h-4 w-4 accent-moss-600"
                      />
                      <div className="w-8 shrink-0">
                        <BookCover title={work.title} coverImageUrl={work.coverImageUrl} />
                      </div>
                      <span className="min-w-0">
                        <span className="block truncate font-display text-sm text-paper-900">{work.title}</span>
                        <span className="block truncate text-xs text-paper-700">
                          {work.authors.join(', ') || 'Unknown author'}
                          {work.shelfIds[0] && shelfNameById.get(work.shelfIds[0]) && (
                            <span className="text-amber-700"> · on &quot;{shelfNameById.get(work.shelfIds[0])}&quot; — picking it moves it here</span>
                          )}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {query.trim() && (
            <div className="flex flex-col gap-1.5 border-t border-paper-200 pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-paper-600">Not in your library yet</h3>
              {search.isFetching && (
                <div className="flex justify-center py-4">
                  <Spinner />
                </div>
              )}
              {!search.isFetching && search.data?.length === 0 && (
                <p className="py-2 text-sm text-paper-700">No matches found.</p>
              )}
              {addingExternalId !== null && (
                <p role="status" className="flex items-center gap-2 py-1 text-sm text-paper-700">
                  <Spinner /> Adding to {shelfName}
                  {chosen.size > 0 ? ` along with the ${chosen.size} you ticked` : ''}…
                </p>
              )}
              <ul className="flex flex-col gap-2">
                {search.data?.map((candidate) => (
                  <li key={`${candidate.externalSource}-${candidate.externalId}`}>
                    <CandidateRow
                      candidate={candidate}
                      disabled={addingExternalId !== null}
                      onSelect={handleAddExternal}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleAdd} isLoading={saving} disabled={chosen.size === 0}>
            {chosen.size > 1 ? `Add ${chosen.size} books` : 'Add book'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
