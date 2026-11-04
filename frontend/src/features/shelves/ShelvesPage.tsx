import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AppShellContext } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { PageSpinner } from '../../components/ui/Spinner';
import { useAssignWorkToShelf, useCreateShelf, useDeleteShelf, useRemoveWorkFromShelf, useShelves } from '../../lib/api/shelves';
import { useWorks } from '../../lib/api/works';
import type { MetadataCandidate, ReadingStatus, Work } from '../../lib/api/types';
import { NetworkError } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';
import { OfflineBooksList } from '../sync/OfflineBooksList';
import { SORT_DIRECTION_LABELS, SORT_OPTIONS, type SortOption } from './shelf-sort';
import { NewShelfRow } from './NewShelfRow';
import { filterShelfWorks } from './shelf-filter';
import { LibrarySearchBox } from './LibrarySearchBox';
import { ShelfSection, type ShelfDrag, type SortSignal } from './ShelfSection';

import { AddBookDialog } from '../library/AddBookDialog';
import { AddedBookToast } from '../library/AddedBookToast';
import { AddEditionDialog } from '../library/AddEditionDialog';
import { BookQuickActionModal } from '../library/BookQuickActionModal';

const STATUS_FILTERS: { status: ReadingStatus; label: string }[] = [
  { status: 'READING', label: 'Currently Reading' },
  { status: 'WANT_TO_READ', label: 'Want to Read' },
  { status: 'FINISHED', label: 'Finished' },
  { status: 'DID_NOT_FINISH', label: 'Did Not Finish' },
];

export function ShelvesPage() {
  const { openAssistant } = useOutletContext<AppShellContext>();
  const navigate = useNavigate();
  const works = useWorks({ pageSize: 100 });
  const shelves = useShelves();
  const createShelf = useCreateShelf();
  const deleteShelf = useDeleteShelf();
  const removeFromShelf = useRemoveWorkFromShelf();
  const assignToShelf = useAssignWorkToShelf();

  // Every shelf renders as its own row, always (T-116) — this is now a cross-cutting filter
  // applied to every row simultaneously, not a choice of which row to view.
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  // Adding a book to the library itself (Phase 13, T-110 — absorbed from the old Library page).
  // ?add=<title author> opens it prefilled, from AI recommendations; the search box opens it on
  // a picked book or the custom-book form.
  const [searchParams, setSearchParams] = useSearchParams();
  const addQuery = searchParams.get('add') ?? '';
  const [isAddBookOpen, setIsAddBookOpen] = useState(addQuery !== '');
  const [addStart, setAddStart] = useState<{ candidate: MetadataCandidate | null; manual: boolean; title?: string; query?: string }>({ candidate: null, manual: false });
  function openAddBook(start: { candidate: MetadataCandidate | null; manual: boolean; title?: string; query?: string } = { candidate: null, manual: false }) {
    setAddStart(start);
    setIsAddBookOpen(true);
  }
  function closeAddBook() {
    setIsAddBookOpen(false);
    setAddStart({ candidate: null, manual: false });
    if (addQuery) setSearchParams({}, { replace: true });
  }
  // A book being dragged between rows, and the "moved" line (with Undo) once it lands.
  const [drag, setDrag] = useState<ShelfDrag | null>(null);
  const [moved, setMoved] = useState<{ title: string; to: string; undo: { workId: string; fromShelfId: string | null; toShelfId: string | null } } | null>(null);
  useEffect(() => {
    if (!moved) return;
    const handle = setTimeout(() => setMoved(null), 8000);
    return () => clearTimeout(handle);
  }, [moved]);
  // The reader's choice of covers or spines is remembered on this device.
  const [viewMode, setViewModeState] = useState<'cover' | 'spine'>(() => {
    try {
      return localStorage.getItem('bunko:shelves-view') === 'spine' ? 'spine' : 'cover';
    } catch {
      return 'cover';
    }
  });
  function setViewMode(mode: 'cover' | 'spine') {
    setViewModeState(mode);
    try {
      localStorage.setItem('bunko:shelves-view', mode);
    } catch {
      // ignore: the choice just won't persist
    }
  }
  const [query, setQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept apart from `error` (which renders at the top of the page) so a refused name shows up
  // beside the name field instead of off-screen (R12-01).
  const [createError, setCreateError] = useState<string | null>(null);
  const [quickActionWorkId, setQuickActionWorkId] = useState<string | null>(null);
  const [deleteShelfTarget, setDeleteShelfTarget] = useState<{ id: string; name: string } | null>(null);
  const [sortSignal, setSortSignal] = useState<SortSignal | null>(null);
  // The select resets after each use (it re-applies on re-pick), so the last arrangement is
  // named beside it instead (R12-04).
  const [activeSort, setActiveSort] = useState<SortOption | null>(() => {
    try {
      const saved = localStorage.getItem('bunko:shelves-sort');
      return SORT_OPTIONS.some((o) => o.value === saved) ? (saved as SortOption) : null;
    } catch {
      return null;
    }
  });
  // A just-added book stays on the page in its shelf row (T-119) — this is an optional next
  // step, not a forced detour like the old auto-opened BookQuickActionModal.
  const [addedBook, setAddedBook] = useState<{ workId: string; title: string } | null>(null);
  const [addingCopyTo, setAddingCopyTo] = useState<string | null>(null);

  // One shelf at a time: dropping a book on another row moves it there (a drop on Unshelved takes
  // it off its shelf). Returns whether it moved, so the row can slot it in at the drop position.
  async function moveWork(from: ShelfDrag, toShelfId: string | null): Promise<boolean> {
    if (from.fromShelfId === toShelfId) return true;
    setError(null);
    try {
      if (toShelfId) await assignToShelf.mutateAsync({ shelfId: toShelfId, workId: from.workId, confirmMove: true });
      else if (from.fromShelfId) await removeFromShelf.mutateAsync({ shelfId: from.fromShelfId, workId: from.workId });
      const title = (works.data?.items ?? []).find((w) => w.id === from.workId)?.title ?? 'The book';
      const toName = toShelfId ? (shelves.data ?? []).find((s) => s.id === toShelfId)?.name ?? 'the shelf' : 'Unshelved';
      setMoved({ title, to: toName, undo: { workId: from.workId, fromShelfId: toShelfId, toShelfId: from.fromShelfId } });
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not move this book.'));
      return false;
    }
  }

  // One shared measurement of the page's own width (T-116), reused by every shelf row's rack-
  // chunking — one ResizeObserver for the whole page, not one per shelf cabinet.
  const [cabinetEl, setCabinetEl] = useState<HTMLDivElement | null>(null);
  const [cabinetWidth, setCabinetWidth] = useState(0);
  useEffect(() => {
    if (!cabinetEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setCabinetWidth(entry.contentRect.width);
    });
    observer.observe(cabinetEl);
    return () => observer.disconnect();
  }, [cabinetEl]);
  // BookSpine's cover width steps up at the `sm` breakpoint (88px -> 96px).
  const [isWideViewport, setIsWideViewport] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 640 : true));
  useEffect(() => {
    function onResize() {
      setIsWideViewport(window.innerWidth >= 640);
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The new shelf appears as its own new rack at the bottom of the bookcase (T-117), not a form
  // at the top of the page — on success it just becomes a normal row once the shelves list
  // refetches, with no forced navigation since there's no "active tab" left to jump to.
  async function handleCreateShelf(name: string) {
    setCreateError(null);
    try {
      const created = await createShelf.mutateAsync(name);
      setIsCreating(false);
      // Shelves are listed alphabetically, so the new one can land well away from the "New Shelf"
      // button the reader just used — bring it into view once its row has mounted (R11-11).
      setTimeout(() => {
        document.getElementById(`shelf-${created.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 300);
    } catch (err) {
      setCreateError(errorMessage(err, 'Could not create this shelf.'));
    }
  }

  async function handleConfirmDeleteShelf() {
    if (!deleteShelfTarget) return;
    setError(null);
    try {
      await deleteShelf.mutateAsync(deleteShelfTarget.id);
      setDeleteShelfTarget(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not delete this shelf.'));
      setDeleteShelfTarget(null);
    }
  }

  const [sortDescending, setSortDescending] = useState(() => {
    try {
      return localStorage.getItem('bunko:shelves-sort-descending') === '1';
    } catch {
      return false;
    }
  });
  function handleApplySort(option: SortOption, descending = sortDescending) {
    try {
      localStorage.setItem('bunko:shelves-sort', option);
      localStorage.setItem('bunko:shelves-sort-descending', descending ? '1' : '0');
    } catch {
      // the choice just won't be remembered
    }
    setActiveSort(option);
    setSortDescending(descending);
    setSortSignal((prev) => ({ option, descending, nonce: (prev?.nonce ?? 0) + 1 }));
  }

  const allItems = useMemo(() => works.data?.items ?? [], [works.data?.items]);

  const statusButtons = useMemo(() => {
    const tabs: { id: ReadingStatus | 'all'; label: string; count: number }[] = [
      { id: 'all', label: 'All books', count: allItems.length },
    ];
    for (const r of STATUS_FILTERS) {
      const count = allItems.filter((w) => w.status === r.status).length;
      if (r.status !== 'DID_NOT_FINISH' || count > 0) {
        tabs.push({ id: r.status, label: r.label, count });
      }
    }
    return tabs;
  }, [allItems]);

  // Grouped once up front: every custom shelf's own books, plus whatever's on none of them.
  const { worksByShelfId, unshelvedWorks } = useMemo(() => {
    const byShelf = new Map<string, Work[]>();
    const unshelved: Work[] = [];
    for (const work of allItems) {
      const shelfId = work.shelfIds[0];
      if (shelfId) {
        const list = byShelf.get(shelfId) ?? [];
        list.push(work);
        byShelf.set(shelfId, list);
      } else {
        unshelved.push(work);
      }
    }
    return { worksByShelfId: byShelf, unshelvedWorks: unshelved };
  }, [allItems]);

  const isFiltered = statusFilter !== 'all' || query.trim() !== '';
  // Every row can end up hidden by the status filter or search; say so rather than leaving a
  // blank page (R11-02).
  const anyRowVisible =
    !isFiltered ||
    (shelves.data ?? []).some((s) => filterShelfWorks(worksByShelfId.get(s.id) ?? [], s.name, statusFilter, query).length > 0) ||
    filterShelfWorks(unshelvedWorks, 'Unshelved', statusFilter, query).length > 0;
  function clearFilters() {
    setStatusFilter('all');
    setQuery('');
  }

  const openBook = (workId: string) => setQuickActionWorkId(workId);

  if (works.isLoading || shelves.isLoading) return <PageSpinner />;
  if (works.isError && works.error instanceof NetworkError) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-paper-200 bg-paper-50 p-5">
        <h2 className="font-display text-lg text-paper-900">You’re offline</h2>
        <p className="text-sm text-paper-600">
          Your shelves will be back when you reconnect. Downloaded books still open, and anything you do in them
          syncs later.
        </p>
        <OfflineBooksList />
      </section>
    );
  }
  if (works.isError || shelves.isError) {
    return <ErrorBanner message={errorMessage(works.error ?? shelves.error, 'Could not load your shelves.')} />;
  }

  // A reader with no books at all gets the first-run welcome, in place of
  // the bookcase chrome entirely (absorbed from the old Library page).
  if (allItems.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <section className="max-w-2xl py-6" aria-labelledby="welcome-heading">
          <h1 id="welcome-heading" className="font-display text-2xl text-paper-900">
            Welcome to your shelves
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-paper-700">
            Bunko keeps one reading journey per book, whether you read it on paper, as an EPUB or PDF, or switch between them.
          </p>
          <ol className="mt-6 flex flex-col gap-4">
            <li className="flex gap-3">
              <span className="font-display text-lg text-moss-700" aria-hidden="true">1</span>
              <div>
                <p className="font-medium text-paper-900">Add a book you’re reading</p>
                <p className="text-sm text-paper-700">Search by title or author; your status, shelves and notes start from there.</p>
                <Button onClick={() => openAddBook()} size="sm" className="mt-2">
                  <Plus className="h-4 w-4" /> Add a book
                </Button>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-display text-lg text-moss-700" aria-hidden="true">2</span>
              <div>
                <p className="font-medium text-paper-900">Read it here, or log your paper copy</p>
                <p className="text-sm text-paper-700">Upload an EPUB or PDF you own to read in Bunko, or time a session with the book in your hands.</p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-display text-lg text-moss-700" aria-hidden="true">3</span>
              <div>
                <p className="font-medium text-paper-900">Or just tell the Assistant</p>
                <p className="text-sm text-paper-700">
                  “I’m reading Piranesi”, “finished Circe, 4 stars”.{' '}
                  <button
                    type="button"
                    onClick={openAssistant}
                    className="focus-visible:focus-ring rounded font-medium text-moss-700 underline underline-offset-4"
                  >
                    Open the Assistant
                  </button>
                </p>
              </div>
            </li>
          </ol>
        </section>

        {isAddBookOpen && (
          <AddBookDialog
            initialQuery={addQuery}
            onClose={closeAddBook}
            onAdded={(workId, title) => {
              closeAddBook();
              setAddedBook({ workId, title });
            }}
          />
        )}
        {quickActionWorkId && <BookQuickActionModal workId={quickActionWorkId} onClose={() => setQuickActionWorkId(null)} />}
        {addedBook && (
          <AddedBookToast
            title={addedBook.title}
            onAddCopy={() => {
              setAddingCopyTo(addedBook.workId);
              setAddedBook(null);
            }}
            onViewDetails={() => {
              navigate(`/library/${addedBook.workId}`);
              setAddedBook(null);
            }}
            onDismiss={() => setAddedBook(null)}
          />
        )}
        {addingCopyTo && (
          <AddEditionDialog workId={addingCopyTo} onClose={() => setAddingCopyTo(null)} onAdded={() => setAddingCopyTo(null)} />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Page Title */}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl text-paper-900">Shelves</h1>
          <p className="mt-1 text-sm text-paper-600">Your personal bookcase, arranged however you like.</p>
        </div>

        <LibrarySearchBox
          works={allItems}
          onOpenWork={openBook}
          onPickCandidate={(candidate, query) => openAddBook({ candidate, manual: false, query })}
          onAddManually={(title) => openAddBook({ candidate: null, manual: true, title })}
        />
      </div>

      {/* Status filter — cross-cutting across every shelf row below, not a view to switch to (T-116) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-serif text-xs italic tracking-wider text-paper-600">Your shelves</span>
          {!isCreating && (
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className="focus-visible:focus-ring inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-display text-xs text-paper-700 hover:bg-paper-200/60 hover:text-paper-900 transition-colors"
            >
              <Plus className="h-3.5 w-3.5 text-wood-600" />
              <span>New Shelf</span>
            </button>
          )}
        </div>

        <div
          className="scrollbar-paper flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5"
          style={{ maskImage: 'linear-gradient(to right, black calc(100% - 24px), transparent)' }}
        >
          {statusButtons.map((tab) => {
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                aria-pressed={isActive}
                aria-label={`${tab.label}, ${tab.count} ${tab.count === 1 ? 'book' : 'books'}`}
                className={`group focus-visible:focus-ring relative flex flex-shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs transition-all duration-150 ${
                  isActive
                    ? 'bg-[#382315] text-wood-200 shadow-md ring-1 ring-wood-400/50'
                    : 'bg-paper-100/90 text-paper-700 hover:bg-paper-200/90 hover:text-paper-900 border border-paper-300/70'
                }`}
              >
                {isActive && <span className="h-1.5 w-1.5 rounded-full bg-wood-200 shadow-[0_0_6px_rgba(201,168,119,0.9)]" />}
                <span className="font-display font-medium tracking-wide">{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-sans ${
                    isActive ? 'bg-wood-900/80 text-wood-200' : 'bg-paper-200 text-paper-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error && <ErrorBanner message={error} />}
      {moved && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-moss-300 bg-moss-50 px-3 py-2 text-sm text-moss-900">
          <span>
            Moved <span className="font-medium">{moved.title}</span> to {moved.to}.
          </span>
          <button
            type="button"
            onClick={() => {
              const undo = moved.undo;
              setMoved(null);
              void moveWork({ workId: undo.workId, fromShelfId: undo.fromShelfId }, undo.toShelfId).then(() => setMoved(null));
            }}
            className="focus-visible:focus-ring rounded font-medium underline underline-offset-4"
          >
            Undo
          </button>
        </p>
      )}

      {/* Page-level controls (T-116): apply to every shelf row below at once, rather than one shelf at a time */}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <select
          aria-label="Sort every shelf by"
          value={activeSort ?? ''}
          onChange={(e) => {
            const value = e.target.value as SortOption | '';
            if (value) handleApplySort(value);
          }}
          className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 py-1.5 pl-2 pr-1.5 text-xs font-medium text-paper-800"
        >
          <option value="" disabled>
            Arrange by…
          </option>
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {activeSort && (
          <button
            type="button"
            onClick={() => handleApplySort(activeSort, !sortDescending)}
            aria-pressed={sortDescending}
            title={sortDescending ? 'Arranged last to first; click for first to last' : 'Arranged first to last; click to reverse'}
            className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-2 py-1.5 text-xs font-medium text-paper-800 hover:bg-paper-100"
          >
            {SORT_DIRECTION_LABELS[activeSort][sortDescending ? 1 : 0]}
          </button>
        )}

        <div className="inline-flex rounded-lg border border-paper-300 bg-paper-50 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setViewMode('cover')}
            aria-pressed={viewMode === 'cover'}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              viewMode === 'cover' ? 'bg-wood-700 text-paper-50 shadow-sm font-semibold' : 'text-paper-700 hover:bg-paper-200/70'
            }`}
          >
            Covers
          </button>
          <button
            type="button"
            onClick={() => setViewMode('spine')}
            aria-pressed={viewMode === 'spine'}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              viewMode === 'spine' ? 'bg-wood-700 text-paper-50 shadow-sm font-semibold' : 'text-paper-700 hover:bg-paper-200/70'
            }`}
          >
            Spines
          </button>
        </div>

        <div className="relative w-48 sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-paper-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter every shelf…"
            className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 py-1.5 pl-8 pr-2.5 text-xs text-paper-800 placeholder:text-paper-400"
          />
        </div>
      </div>

      {/* Every shelf, always, stacked as rows of one single bookcase (T-116) */}
      <div ref={setCabinetEl}>
      <div className="bg-wood-frame flex flex-col gap-5 rounded-xl border border-wood-900/40 p-4 shadow-card">
        {!anyRowVisible && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-paper-200 bg-paper-50 p-8 text-center">
            <p className="font-display text-lg text-paper-900">No books match</p>
            <p className="text-sm text-paper-700">
              {query.trim() ? `Nothing on your shelves matches “${query.trim()}”` : 'Nothing on your shelves has that status'}
              {query.trim() && statusFilter !== 'all' ? ' with this status filter' : ''}.
            </p>
            <Button size="sm" variant="secondary" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        )}
        {(shelves.data ?? []).map((shelf) => (
          <ShelfSection
            key={shelf.id}
            shelfId={shelf.id}
            name={shelf.name}
            works={worksByShelfId.get(shelf.id) ?? []}
            statusFilter={statusFilter}
            query={query}
            viewMode={viewMode}
            isWideViewport={isWideViewport}
            cabinetWidth={cabinetWidth}
            sortSignal={sortSignal}
            initialSort={activeSort ? { option: activeSort, descending: sortDescending } : null}
            drag={drag}
            onDragStartWork={setDrag}
            onDragEndWork={() => setDrag(null)}
            onMoveWork={moveWork}
            onOpen={openBook}
            onRemove={(workId) => void moveWork({ workId, fromShelfId: shelf.id }, null)}
            onDeleteShelf={() => setDeleteShelfTarget({ id: shelf.id, name: shelf.name })}
          />
        ))}

        {/* Where a book lands when it's added without a shelf — always there, so there's always
            somewhere to pick books up from and put them back. */}
        <ShelfSection
          shelfId={null}
          name="Unshelved"
          works={unshelvedWorks}
          statusFilter={statusFilter}
          query={query}
          viewMode={viewMode}
          isWideViewport={isWideViewport}
          cabinetWidth={cabinetWidth}
          sortSignal={sortSignal}
          initialSort={activeSort ? { option: activeSort, descending: sortDescending } : null}
          drag={drag}
          onDragStartWork={setDrag}
          onDragEndWork={() => setDrag(null)}
          onMoveWork={moveWork}
          onOpen={openBook}
          emptyMessage="Books you add without a shelf wait here. Drag one onto a shelf to put it away."
        />

        {isCreating && (
          <NewShelfRow
            isCreating={createShelf.isPending}
            error={createError}
            onCreate={handleCreateShelf}
            onCancel={() => {
              setIsCreating(false);
              setCreateError(null);
            }}
          />
        )}
      </div>
      </div>

      {isAddBookOpen && (
        <AddBookDialog
          initialQuery={addQuery || addStart.query || ''}
          initialCandidate={addStart.candidate}
          startManual={addStart.manual}
          initialManualTitle={addStart.title}
          onClose={closeAddBook}
          onAdded={(workId, title) => {
            closeAddBook();
            setAddedBook({ workId, title });
          }}
        />
      )}

      {quickActionWorkId && (
        <BookQuickActionModal
          workId={quickActionWorkId}
          onClose={() => setQuickActionWorkId(null)}
        />
      )}

      {addedBook && (
        <AddedBookToast
          title={addedBook.title}
          onAddCopy={() => {
            setAddingCopyTo(addedBook.workId);
            setAddedBook(null);
          }}
          onViewDetails={() => {
            navigate(`/library/${addedBook.workId}`);
            setAddedBook(null);
          }}
          onDismiss={() => setAddedBook(null)}
        />
      )}
      {addingCopyTo && (
        <AddEditionDialog workId={addingCopyTo} onClose={() => setAddingCopyTo(null)} onAdded={() => setAddingCopyTo(null)} />
      )}

      {deleteShelfTarget && (
        <ConfirmDialog
          title="Delete shelf"
          message={`Delete "${deleteShelfTarget.name}" shelf? The books stay in your library.`}
          confirmLabel="Delete"
          isConfirming={deleteShelf.isPending}
          onConfirm={handleConfirmDeleteShelf}
          onClose={() => setDeleteShelfTarget(null)}
        />
      )}
    </div>
  );
}
