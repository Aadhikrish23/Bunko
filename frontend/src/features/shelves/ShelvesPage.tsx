import { Modal } from '../../components/ui/Modal';
import { CheckSquare, ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams, useLocation } from 'react-router-dom';
import type { AppShellContext } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { PageSpinner } from '../../components/ui/Spinner';
import { useAssignWorkToShelf, useCreateShelf, useDeleteShelf, useRemoveWorkFromShelf, useRenameShelf, useShelves } from '../../lib/api/shelves';
import { useAllWorks } from '../../lib/api/works';
import type { MetadataCandidate, ReadingStatus, Work } from '../../lib/api/types';
import { NetworkError } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';
import { useMediaQuery } from '../../lib/use-media-query';
import { OfflineBooksList } from '../sync/OfflineBooksList';
import { SORT_DIRECTION_LABELS, SORT_OPTIONS, type SortOption } from './shelf-sort';
import { SHELF_THEMES, librarySummary, useShelfTheme, type ShelfThemeChoice } from './shelf-theme';
import { NewShelfRow } from './NewShelfRow';
import { EmptyRack } from './EmptyRack';
import { bookcaseLayout, RACK_GAP } from './bookcase-layout';
import { filterShelfWorks } from './shelf-filter';
import type { ShelvesIntent } from '../../components/layout/GlobalSearch';
import { ShelfSection, type ShelfDrag, type SortSignal } from './ShelfSection';

import { AddBookDialog } from '../library/AddBookDialog';
import { AddedBookToast } from '../library/AddedBookToast';
import { AddEditionDialog } from '../library/AddEditionDialog';
import { BookQuickActionModal } from '../library/BookQuickActionModal';

// A phone, upright or on its side: shelves run down one page instead of standing side by side in pages.
const PHONE_SCREEN = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)';

const STATUS_FILTERS: { status: ReadingStatus; label: string }[] = [
  { status: 'READING', label: 'Currently Reading' },
  { status: 'WANT_TO_READ', label: 'Want to Read' },
  { status: 'FINISHED', label: 'Finished' },
  { status: 'DID_NOT_FINISH', label: 'Did Not Finish' },
];

export function ShelvesPage() {
  const { openAssistant } = useOutletContext<AppShellContext>();
  const navigate = useNavigate();
  const works = useAllWorks();
  const shelves = useShelves();
  const createShelf = useCreateShelf();
  const deleteShelf = useDeleteShelf();
  const renameShelf = useRenameShelf();
  const removeFromShelf = useRemoveWorkFromShelf();
  const assignToShelf = useAssignWorkToShelf();

  // Every shelf renders as its own row, always (T-116) — this is now a cross-cutting filter
  // applied to every row simultaneously, not a choice of which row to view.
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [arranging, setArranging] = useState(false);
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
  // What the top bar's search asked for, taken once and then dropped from the history entry.
  const location = useLocation();
  useEffect(() => {
    const intent = location.state as ShelvesIntent | null;
    if (!intent?.openWork && !intent?.add) return;
    if (intent.openWork) setQuickActionWorkId(intent.openWork);
    if (intent.add) openAddBook(intent.add);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);
  // A book being dragged between rows, and the "moved" line (with Undo) once it lands.
  const [drag, setDrag] = useState<ShelfDrag | null>(null);
  type MoveUndo = { workId: string; volumeIds?: string[]; fromShelfId: string | null; toShelfId: string | null };
  const [moved, setMoved] = useState<{ title: string; to: string; undo: MoveUndo[] } | null>(null);
  // Select mode: books picked to move together, and the shelf chosen for them.
  const [selecting, setSelecting] = useState(false);
  const [picks, setPicks] = useState<Map<string, ShelfDrag>>(new Map());
  const [moveTarget, setMoveTarget] = useState('');
  const [bulkMoving, setBulkMoving] = useState(false);
  function toggleSelect(pick: ShelfDrag) {
    setPicks((current) => {
      const next = new Map(current);
      if (next.has(pick.workId)) next.delete(pick.workId);
      else next.set(pick.workId, pick);
      return next;
    });
  }
  function stopSelecting() {
    setSelecting(false);
    setPicks(new Map());
    setMoveTarget('');
  }
  useEffect(() => {
    if (!moved) return;
    const handle = setTimeout(() => setMoved(null), 8000);
    return () => clearTimeout(handle);
  }, [moved]);
  // The reader's choice of covers or spines is remembered on this device.
  const [viewMode, setViewModeState] = useState<'cover' | 'spine'>(() => {
    try {
      return localStorage.getItem('bunko:shelves-view') === 'cover' ? 'cover' : 'spine';
    } catch {
      return 'spine';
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
      // A set of volumes moves as one, so Undo brings all of it back.
      for (const workId of new Set([from.workId, ...(from.volumeIds ?? [])])) {
        if (toShelfId) await assignToShelf.mutateAsync({ shelfId: toShelfId, workId, confirmMove: true });
        else if (from.fromShelfId) await removeFromShelf.mutateAsync({ shelfId: from.fromShelfId, workId });
      }
      const title = (works.data?.items ?? []).find((w) => w.id === from.workId)?.title ?? 'The book';
      const toName = toShelfId ? (shelves.data ?? []).find((s) => s.id === toShelfId)?.name ?? 'the shelf' : 'Unshelved';
      setMoved({ title, to: toName, undo: [{ workId: from.workId, volumeIds: from.volumeIds, fromShelfId: toShelfId, toShelfId: from.fromShelfId }] });
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not move this book.'));
      return false;
    }
  }

  // The picked books go to one shelf together (or off their shelves, for Unshelved).
  async function moveSelected() {
    const toShelfId = moveTarget === 'unshelved' ? null : moveTarget;
    if (!moveTarget || bulkMoving) return;
    const items = [...picks.values()].filter((pick) => pick.fromShelfId !== toShelfId);
    if (items.length === 0) {
      stopSelecting();
      return;
    }
    setError(null);
    setBulkMoving(true);
    const done: MoveUndo[] = [];
    try {
      for (const item of items) {
        for (const workId of new Set([item.workId, ...(item.volumeIds ?? [])])) {
          if (toShelfId) await assignToShelf.mutateAsync({ shelfId: toShelfId, workId, confirmMove: true });
          else if (item.fromShelfId) await removeFromShelf.mutateAsync({ shelfId: item.fromShelfId, workId });
        }
        done.push({ workId: item.workId, volumeIds: item.volumeIds, fromShelfId: toShelfId, toShelfId: item.fromShelfId });
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not move every book.'));
    }
    setBulkMoving(false);
    if (done.length > 0) {
      const toName = toShelfId ? (shelves.data ?? []).find((s) => s.id === toShelfId)?.name ?? 'the shelf' : 'Unshelved';
      setMoved({ title: `${done.length} ${done.length === 1 ? 'book' : 'books'}`, to: toName, undo: done });
    }
    stopSelecting();
  }

  // The bookcase is measured once for the whole page: its width sets the columns, and the room
  // below it sets how many rows of shelves make a page.
  const [cabinetEl, setCabinetEl] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  // Measured before the first paint, or the case would show one column and then jump under the pointer.
  useLayoutEffect(() => {
    if (!cabinetEl || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      // What is kept for the bookcase's top and plinth, the page arrows and the page's own padding.
      const reserve = window.innerWidth < 768 ? 150 : 130;
      setRoom({
        width: cabinetEl.clientWidth,
        height: window.innerHeight - (cabinetEl.getBoundingClientRect().top + window.scrollY) - reserve,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(cabinetEl);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [cabinetEl]);
  const flows = useMediaQuery(PHONE_SCREEN);
  const [page, setPage] = useState(0);
  // A shelf just made, to turn the bookcase to once it has arrived.
  const [showShelf, setShowShelf] = useState<string | null>(null);
  // How many racks each shelf fills; each one says so as it lays its books out.
  const [rackCounts, setRackCounts] = useState<Record<string, number>>({});
  const onRacks = useCallback(
    (key: string, count: number) => setRackCounts((counts) => (counts[key] === count ? counts : { ...counts, [key]: count })),
    [],
  );

  // The new shelf appears as its own new rack at the bottom of the bookcase (T-117), not a form
  // at the top of the page — on success it just becomes a normal row once the shelves list
  // refetches, with no forced navigation since there's no "active tab" left to jump to.
  async function handleCreateShelf(name: string) {
    setCreateError(null);
    try {
      const created = await createShelf.mutateAsync(name);
      setIsCreating(false);
      // Shelves are listed alphabetically, so the new one can land on another page (R11-11).
      setShowShelf(created.id);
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
  const shelfTheme = useShelfTheme();
  const selectedIds = useMemo(() => new Set(picks.keys()), [picks]);
  const summary = useMemo(() => librarySummary(allItems.map((w) => w.status)), [allItems]);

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

  // One rack per shelf, side by side: every shelf's racks in turn, then Unshelved.
  const { columns, maxBoards, levelWidth } = bookcaseLayout(room.width, room.height, flows);
  const minBoards = flows ? 1 : 2;
  const keys = [...(shelves.data ?? []).map((s) => `shelf:${s.id}`), 'unshelved'];
  const firstRack = new Map<string, number>();
  let taken = 0;
  for (const key of keys) {
    firstRack.set(key, taken);
    taken += rackCounts[key] ?? 0;
  }
  const pages = flows ? 1 : Math.max(1, Math.ceil((taken + (isCreating ? 1 : 0)) / columns));
  const current = Math.min(page, pages - 1);
  const windowOf = (key: string) => {
    const from = flows ? 0 : current * columns - (firstRack.get(key) ?? 0);
    return { from, to: flows ? Infinity : from + columns, levelWidth, maxBoards, minBoards, onRacks };
  };
  const onThisPage = Math.max(0, Math.min(columns, taken - current * columns));
  const formOnPage = isCreating && current === pages - 1;
  // New Shelf is an empty rack after the last one. With no room there it sits beside the page
  // arrows, and only its name form takes a rack.
  const newShelfInCase = !isCreating && current === pages - 1 && (flows || onThisPage < columns);
  if (!flows && showShelf && rackCounts[`shelf:${showShelf}`]) {
    setShowShelf(null);
    setPage(Math.floor(firstRack.get(`shelf:${showShelf}`)! / columns));
  }
  function startShelf() {
    setIsCreating(true);
    // The form stands after the last rack.
    setPage(flows ? 0 : Math.floor(taken / columns));
  }
  const turn = (step: number) => setPage(Math.min(pages - 1, Math.max(0, current + step)));

  // With no pages to turn, a new shelf is scrolled to instead.
  const shelfArrived = showShelf !== null && Boolean(rackCounts[`shelf:${showShelf}`]);
  useEffect(() => {
    if (!flows || !shelfArrived) return;
    document.getElementById(`shelf-${showShelf}`)?.scrollIntoView({ block: 'center' });
    setShowShelf(null);
  }, [flows, shelfArrived, showShelf]);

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

  // One dialog, at the same place in the tree whether the library is empty or not: otherwise the first
  // book added would swap it for a fresh one, losing whatever else was being added.
  const addDialog = isAddBookOpen && (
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
  );

  // A reader with no books at all gets the first-run welcome, in place of
  // the bookcase chrome entirely (absorbed from the old Library page).
  if (allItems.length === 0) {
    return (
      <>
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
      {addDialog}
      </>
    );
  }

  const viewControls = (
    <>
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

        <select
          aria-label="Bookcase finish"
          value={shelfTheme.choice}
          onChange={(e) => shelfTheme.setChoice(e.target.value as ShelfThemeChoice)}
          className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 py-1.5 pl-2 pr-1.5 text-xs font-medium text-paper-800"
        >
          {SHELF_THEMES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-paper-300 bg-paper-50 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setViewMode('cover')}
            aria-pressed={viewMode === 'cover'}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              viewMode === 'cover' ? 'bg-wood-700 text-cream shadow-sm font-semibold' : 'text-paper-700 hover:bg-paper-200/70'
            }`}
          >
            Covers
          </button>
          <button
            type="button"
            onClick={() => setViewMode('spine')}
            aria-pressed={viewMode === 'spine'}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              viewMode === 'spine' ? 'bg-wood-700 text-cream shadow-sm font-semibold' : 'text-paper-700 hover:bg-paper-200/70'
            }`}
          >
            Spines
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (selecting) stopSelecting();
            else {
              setSelecting(true);
              setArranging(false);
            }
          }}
          aria-pressed={selecting}
          className={`focus-visible:focus-ring inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
            selecting ? 'border-moss-400 bg-moss-600 text-white' : 'border-paper-300 bg-paper-50 text-paper-800 hover:bg-paper-100'
          }`}
        >
          <CheckSquare aria-hidden="true" className="h-3.5 w-3.5" />
          {selecting ? 'Done' : 'Select'}
        </button>

        <div className="relative w-full md:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-paper-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter every shelf…"
            className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 py-1.5 pl-8 pr-2.5 text-xs text-paper-800 placeholder:text-paper-400"
          />
        </div>
    </>
  );

  return (
    <>
    <div data-shelf-theme={shelfTheme.theme} className="mx-auto flex w-full max-w-[1500px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-col">
          <h1 className="font-display text-2xl text-paper-900">Shelves</h1>
          {!works.isLoading && <p className="text-xs text-paper-600">{summary}</p>}
        </div>
        {/* Status filter: cuts across every shelf, not a view to switch to (T-116) */}
        <div className="scrollbar-paper order-last flex w-full min-w-0 max-w-full items-center gap-2 overflow-x-auto py-1 md:order-none md:w-auto md:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)]">
          {statusButtons.map((tab) => {
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                aria-pressed={isActive}
                aria-label={`${tab.label}, ${tab.count} ${tab.count === 1 ? 'book' : 'books'}`}
                className={`group focus-visible:focus-ring relative flex flex-shrink-0 items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-xs md:px-3.5 md:py-2 transition-all duration-150 ${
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
        <button
          type="button"
          onClick={() => setArranging(true)}
          aria-label="View and arrange"
          className="focus-visible:focus-ring ml-auto flex h-11 w-11 items-center justify-center rounded-full border border-paper-300 text-paper-800 md:hidden"
        >
          <SlidersHorizontal aria-hidden="true" className="h-5 w-5" />
        </button>
        <div className="min-w-0 grow max-md:hidden">
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">{viewControls}</div>
        </div>
      </div>
      {arranging && (
        <Modal title="View and arrange" onClose={() => setArranging(false)}>
          <div className="flex flex-col items-start gap-3">{viewControls}</div>
        </Modal>
      )}

      {error && <ErrorBanner message={error} />}
      {selecting && (
        <div
          role="region"
          aria-label="Move selected books"
          className="fixed inset-x-0 bottom-20 z-30 mx-auto flex w-fit max-w-[94vw] flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-moss-300 bg-paper-50 px-4 py-2.5 text-sm text-paper-900 shadow-lg md:bottom-6"
        >
          <span aria-live="polite" className="font-medium">
            {picks.size === 0 ? 'Tap books to pick them' : `${picks.size} ${picks.size === 1 ? 'book' : 'books'} selected`}
          </span>
          <select
            aria-label="Move selected books to"
            value={moveTarget}
            onChange={(e) => setMoveTarget(e.target.value)}
            className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 py-1.5 pl-2 pr-1.5 text-xs font-medium text-paper-800"
          >
            <option value="" disabled>
              Move to…
            </option>
            {(shelves.data ?? []).map((shelf) => (
              <option key={shelf.id} value={shelf.id}>
                {shelf.name}
              </option>
            ))}
            <option value="unshelved">Unshelved</option>
          </select>
          <Button size="sm" onClick={() => void moveSelected()} disabled={picks.size === 0 || !moveTarget || bulkMoving}>
            {bulkMoving ? 'Moving…' : 'Move'}
          </Button>
          <button type="button" onClick={stopSelecting} className="focus-visible:focus-ring rounded text-xs font-medium underline underline-offset-4">
            Cancel
          </button>
        </div>
      )}
      {moved && (
        <p role="status" className="fixed inset-x-0 bottom-20 z-30 mx-auto flex w-fit max-w-[90vw] flex-wrap items-center gap-x-3 gap-y-1 shadow-lg md:bottom-6 rounded-lg border border-moss-300 bg-moss-50 px-3 py-2 text-sm text-moss-900">
          <span>
            Moved <span className="font-medium">{moved.title}</span> to {moved.to}.
          </span>
          <button
            type="button"
            onClick={() => {
              const undo = moved.undo;
              setMoved(null);
              void (async () => {
                for (const step of undo) await moveWork(step, step.toShelfId);
                setMoved(null);
              })();
            }}
            className="focus-visible:focus-ring rounded font-medium underline underline-offset-4"
          >
            Undo
          </button>
        </p>
      )}

      {/* Every shelf, always, stacked as rows of one single bookcase (T-116) */}
      <div ref={setCabinetEl}>
      <div
        className="grid items-end"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: RACK_GAP, rowGap: flows ? RACK_GAP : 0 }}
      >
        {!anyRowVisible && (
          <div className="col-span-full flex flex-col items-center gap-3 rounded-xl border border-paper-200 bg-paper-50 p-8 text-center">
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
            {...windowOf(`shelf:${shelf.id}`)}
            sortSignal={sortSignal}
            initialSort={activeSort ? { option: activeSort, descending: sortDescending } : null}
            drag={drag}
            selecting={selecting}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onDragStartWork={setDrag}
            onDragEndWork={() => setDrag(null)}
            onMoveWork={moveWork}
            onOpen={openBook}
            onRemove={(workId, volumeIds) => void moveWork({ workId, volumeIds, fromShelfId: shelf.id }, null)}
            onDeleteShelf={() => setDeleteShelfTarget({ id: shelf.id, name: shelf.name })}
            onRenameShelf={(name) => renameShelf.mutateAsync({ shelfId: shelf.id, name })}
            // Dragging does not work by finger; a tap on a book offers the shelves.
            emptyMessage={flows ? 'No books yet. Tap a book, then choose this shelf.' : undefined}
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
          {...windowOf('unshelved')}
          sortSignal={sortSignal}
          initialSort={activeSort ? { option: activeSort, descending: sortDescending } : null}
          drag={drag}
          selecting={selecting}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onDragStartWork={setDrag}
          onDragEndWork={() => setDrag(null)}
          onMoveWork={moveWork}
          onOpen={openBook}
          emptyMessage={`Books you add without a shelf wait here. ${flows ? 'Tap one to choose its shelf.' : 'Drag one onto a shelf to put it away.'}`}
        />

        {formOnPage && (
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
        {anyRowVisible && newShelfInCase && (
          <EmptyRack boards={Math.min(minBoards, maxBoards)}>
            <button
              type="button"
              onClick={startShelf}
              className="focus-visible:focus-ring group flex items-center gap-2 rounded-full border border-dashed border-cream/40 px-4 py-2 font-display text-sm italic text-cream/80 hover:border-cream hover:text-cream"
            >
              <Plus aria-hidden="true" className="h-4 w-4 transition-transform motion-safe:group-hover:rotate-90" />
              New Shelf
            </button>
          </EmptyRack>
        )}
      </div>
      </div>

      {!flows && (pages > 1 || (!newShelfInCase && !isCreating)) && (
        <nav aria-label="Bookcase pages" className="flex items-center justify-start gap-2 whitespace-nowrap sm:justify-center sm:gap-4 text-sm text-paper-700">
          {([-1, 1] as const).map((step) => (
            <button
              key={step}
              type="button"
              aria-label={step < 0 ? 'Previous shelves' : 'Next shelves'}
              disabled={step < 0 ? current === 0 : current === pages - 1}
              onClick={() => turn(step)}
              // Holding a dragged book over an arrow turns the page, so it can be moved there.
              onDragEnter={() => drag && turn(step)}
              onDragOver={(e) => e.preventDefault()}
              className={`focus-visible:focus-ring flex h-9 w-14 items-center justify-center rounded-full border border-paper-300 hover:bg-paper-200 disabled:opacity-35 ${step < 0 ? 'order-1' : 'order-3'}`}
            >
              {step < 0 ? <ChevronLeft aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
            </button>
          ))}
          <span className="order-2" aria-live="polite">
            Page {current + 1} of {pages}
          </span>
          {!newShelfInCase && !isCreating && (
            <button
              type="button"
              onClick={startShelf}
              aria-label="New Shelf"
              className="focus-visible:focus-ring order-4 flex h-9 items-center gap-1.5 rounded-full border border-paper-300 px-3 sm:ml-4 sm:px-4 hover:bg-paper-200"
            >
              <Plus aria-hidden="true" className="h-4 w-4" /> <span className="hidden sm:inline">New Shelf</span>
            </button>
          )}
        </nav>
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
    {addDialog}
    </>
  );
}
