import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '../../components/ui/Spinner';
import { useMetadataSearch } from '../../lib/api/metadata';
import { errorMessage } from '../../lib/error-message';
import { useShelves } from '../../lib/api/shelves';
import type { MetadataCandidate, Work } from '../../lib/api/types';
import { fuzzyMatches } from '../../lib/fuzzy-match';
import { useDebouncedValue } from '../../lib/use-debounced-callback';
import { BookCover } from '../library/BookCover';
import { titleSortKey } from './shelf-sort';

const MAX_PER_SECTION = 6;

/**
 * The one search box on the Shelves page: books already in the library first, then (below)
 * books that aren't yet, from Bunko's metadata providers. Picking a library book opens it; picking
 * an outside book starts adding it.
 */
export function LibrarySearchBox({
  works,
  onOpenWork,
  onPickCandidate,
  onAddManually,
}: {
  works: Work[];
  onOpenWork: (workId: string) => void;
  /** The book picked, and what was searched for (so "Back to search" can show the results again). */
  onPickCandidate: (candidate: MetadataCandidate, query: string) => void;
  /** The custom-book form, with what was searched for as its title. */
  onAddManually: (title: string) => void;
}) {
  const shelves = useShelves();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const debounced = useDebouncedValue(query.trim(), 350);
  const search = useMetadataSearch(debounced);

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [isOpen]);

  const shelfName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of shelves.data ?? []) map.set(s.id, s.name);
    return map;
  }, [shelves.data]);

  const q = query.trim().toLowerCase();
  const inLibrary = useMemo(() => {
    if (!q) return [];
    return works.filter((w) => fuzzyMatches(q, w.title, ...w.authors)).sort((a, b) => titleSortKey(a.title).localeCompare(titleSortKey(b.title)));
  }, [works, q]);

  // An outside result that is the same book as one already owned would only invite a duplicate.
  const owned = useMemo(() => new Set(works.map((w) => w.title.trim().toLowerCase())), [works]);
  const outside = useMemo(
    () => (search.data ?? []).filter((c) => !owned.has(c.title.trim().toLowerCase())).slice(0, MAX_PER_SECTION),
    [search.data, owned],
  );

  const showPanel = isOpen && q.length > 0;
  const searching = search.isFetching || debounced !== q;
  // The outside catalogues can take a while; say so instead of leaving a bare spinner.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!searching) {
      setSlow(false);
      return undefined;
    }
    const handle = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(handle);
  }, [searching]);

  function close() {
    setIsOpen(false);
    setQuery('');
  }

  return (
    <div ref={rootRef} className="relative w-full sm:max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-paper-500" aria-hidden="true" />
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
        placeholder="Search your books…"
        aria-label="Search your books"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="library-search-results"
        autoComplete="off"
        className="focus-visible:focus-ring w-full rounded-lg border border-paper-300 bg-paper-50 py-2 pl-9 pr-3 text-sm text-paper-900 placeholder:text-paper-500"
      />

      {showPanel && (
        <div
          id="library-search-results"
          className="fixed inset-x-3 top-16 z-50 flex max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-xl border border-paper-300 bg-paper-50 p-3 shadow-card sm:absolute sm:inset-x-0 sm:top-full sm:mt-1.5 sm:min-w-[26rem]"
        >
          <div className="flex flex-col gap-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-paper-600">In your library</h3>
            {inLibrary.length === 0 ? (
              <p className="py-1.5 text-sm text-paper-700">None of your books match.</p>
            ) : (
              <ul className="flex flex-col">
                {inLibrary.slice(0, MAX_PER_SECTION).map((work) => {
                  const shelf = work.shelfIds[0] ? shelfName.get(work.shelfIds[0]) : undefined;
                  return (
                    <li key={work.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenWork(work.id);
                          close();
                        }}
                        className="focus-visible:focus-ring flex w-full items-center gap-3 rounded-md p-1.5 text-left hover:bg-paper-100"
                      >
                        <div className="w-8 shrink-0">
                          <BookCover title={work.title} coverImageUrl={work.coverImageUrl} workId={work.id} authors={work.authors} />
                        </div>
                        <span className="min-w-0">
                          <span className="block truncate font-display text-sm text-paper-900">{work.title}</span>
                          <span className="block truncate text-xs text-paper-700">
                            {work.authors.join(', ') || 'Unknown author'} · {shelf ?? 'Unshelved'}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {inLibrary.length > MAX_PER_SECTION && (
              <p className="px-1.5 text-xs text-paper-600">+{inLibrary.length - MAX_PER_SECTION} more — keep typing to narrow it down.</p>
            )}
          </div>

          <div className="flex flex-col gap-1 border-t border-paper-200 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-paper-600">Not in your library yet</h3>
            {searching && outside.length === 0 && (
              <div role="status" className="flex flex-col items-center gap-1 py-3 text-center">
                <Spinner />
                <p className="text-xs text-paper-600">
                  {slow ? 'Still searching the catalogues. This can take a few seconds…' : 'Searching the catalogues…'}
                </p>
              </div>
            )}
            {!searching && outside.length === 0 && (
              <p className="py-1.5 text-sm text-paper-700">
                {search.isError ? errorMessage(search.error, 'The book catalogues are not answering.') : 'No other books found.'}
              </p>
            )}
            <ul className="flex flex-col">
              {outside.map((candidate) => (
                <li key={`${candidate.externalSource}-${candidate.externalId}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onPickCandidate(candidate, query.trim());
                      close();
                    }}
                    className="focus-visible:focus-ring flex w-full items-center gap-3 rounded-md p-1.5 text-left hover:bg-moss-50"
                  >
                    <div className="w-8 shrink-0">
                      <BookCover title={candidate.title} coverImageUrl={candidate.coverImageUrl} />
                    </div>
                    <span className="min-w-0">
                      <span className="block truncate font-display text-sm text-paper-900">{candidate.title}</span>
                      <span className="block truncate text-xs text-paper-700">
                        {candidate.authors.join(', ') || 'Unknown author'}
                        {candidate.firstPublishYear ? ` · ${candidate.firstPublishYear}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                onAddManually(query.trim());
                close();
              }}
              className="focus-visible:focus-ring mt-1 self-start rounded text-xs font-medium text-moss-700 hover:underline"
            >
              Can&rsquo;t find it? Add a custom book
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
