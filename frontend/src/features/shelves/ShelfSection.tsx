import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReadingStatus, Work } from '../../lib/api/types';
import { useSaveShelfArrangement, useShelfArrangement } from '../../lib/api/shelves';
import { groupWorksForShelf } from './group-works';
import { filterShelfWorks } from './shelf-filter';
import { chunkWorks, computeBooksPerRack } from './rack-layout';
import { getShelfOrder, saveShelfOrder, sortWorksByOrder } from './shelf-order';
import type { SortOption } from './shelf-sort';
import { sortWorksForOption } from './shelf-sort';
import { ShelfRow } from './ShelfRow';

export interface SortSignal {
  option: SortOption;
  /** Last to first (newest, highest, Z to A). */
  descending: boolean;
  nonce: number;
}

/** The book being dragged, and the shelf it was picked up from (null = Unshelved). One per page. */
export interface ShelfDrag {
  workId: string;
  fromShelfId: string | null;
}

interface ShelfSectionProps {
  /** null for the synthetic "Unshelved" row — not a real Shelf, so it has no id or delete. */
  shelfId: string | null;
  name: string;
  /** Every book on this shelf — filtering by statusFilter/query happens inside. */
  works: Work[];
  statusFilter: ReadingStatus | 'all';
  query: string;
  viewMode: 'cover' | 'spine';
  isWideViewport: boolean;
  cabinetWidth: number;
  sortSignal: SortSignal | null;
  /** The arrangement the page says is active: a shelf with no order of its own yet starts in it. */
  initialSort?: { option: SortOption; descending: boolean } | null;
  drag: ShelfDrag | null;
  onDragStartWork: (drag: ShelfDrag) => void;
  onDragEndWork: () => void;
  /** A book from another row was dropped here; resolves once it has really moved. */
  onMoveWork: (drag: ShelfDrag, toShelfId: string | null) => Promise<boolean>;
  onOpen: (workId: string) => void;
  onRemove?: (workId: string) => void;
  onDeleteShelf?: () => void;
  emptyMessage?: string;
}

// One shelf's own section of the bookcase (T-116) — every shelf renders one of these, always,
// stacked inside the single case. Drag-reorder, sort, and the page-level status/search filters
// all apply within this shelf's own books; dragging a book from another row onto this one moves
// it here (a book is on one shelf at a time, so this is a move, never a copy).
export function ShelfSection({
  shelfId,
  name,
  works,
  statusFilter,
  query,
  viewMode,
  isWideViewport,
  cabinetWidth,
  sortSignal,
  initialSort,
  drag,
  onDragStartWork,
  onDragEndWork,
  onMoveWork,
  onOpen,
  onRemove,
  onDeleteShelf,
  emptyMessage,
}: ShelfSectionProps) {
  const tabKey = shelfId ? `shelf:${shelfId}` : 'unshelved';
  const arrangementQuery = useShelfArrangement(tabKey, Boolean(shelfId));
  const saveArrangement = useSaveShelfArrangement();

  // Local reordering memory, seeded from the account's saved order once it
  // arrives (or straight from localStorage for the local-only Unshelved
  // row) — reacts immediately to a drop instead of waiting on a round trip.
  const [order, setOrder] = useState<string[]>(() => getShelfOrder(tabKey));
  const [hasLocalOrder, setHasLocalOrder] = useState(false);
  useEffect(() => {
    const workIds = arrangementQuery.data?.workIds;
    if (!workIds || workIds.length === 0 || hasLocalOrder) return;
    setOrder(workIds);
    saveShelfOrder(tabKey, workIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrangementQuery.data]);

  function persistOrder(newOrder: string[]) {
    saveShelfOrder(tabKey, newOrder);
    setOrder(newOrder);
    setHasLocalOrder(true);
    if (shelfId) saveArrangement.mutate({ tabKey, workIds: newOrder });
  }

  // A page-level sort pick (ShelvesPage) re-sorts every visible shelf at once — same
  // persisted-order path as a drag, so the result can still be dragged again afterward.
  useEffect(() => {
    if (!sortSignal) return;
    const sorted = sortWorksForOption(works, sortSignal.option);
    if (sortSignal.descending) sorted.reverse();
    persistOrder(sorted.map((w) => w.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortSignal]);

  // The page names an arrangement ("Title, A → Z"); a shelf that has no order of its own yet starts in it, so the label is true.
  // (An order left on this browser by another account names books that are not here: that is no order either.)
  const hasOrderOfItsOwn = order.some((id) => works.some((w) => w.id === id));
  const noOrderYet = !hasOrderOfItsOwn && !hasLocalOrder;
  const settled = !shelfId || !arrangementQuery.isLoading;
  const savedOnServer = (arrangementQuery.data?.workIds?.length ?? 0) > 0;
  useEffect(() => {
    if (!initialSort || !noOrderYet || !settled || savedOnServer || works.length < 2) return;
    const sorted = sortWorksForOption(works, initialSort.option);
    if (initialSort.descending) sorted.reverse();
    persistOrder(sorted.map((w) => w.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noOrderYet, settled, savedOnServer, works.length]);

  const orderedWorks = useMemo(() => sortWorksByOrder(works, order), [works, order]);

  const lowerQuery = query.trim().toLowerCase();
  const visibleWorks = useMemo(
    () => filterShelfWorks(orderedWorks, name, statusFilter, query),
    [orderedWorks, name, statusFilter, query],
  );

  const booksPerRack = useMemo(
    () => computeBooksPerRack(cabinetWidth, viewMode, isWideViewport),
    [cabinetWidth, viewMode, isWideViewport],
  );
  const racks = useMemo(() => {
    // With an arrangement picked (Title, Date added...) the books stand in that order on every rack; with none, they
    // are grouped by series and genre the way a physical bookcase would be.
    const groups = initialSort ? [] : groupWorksForShelf(visibleWorks);
    if (groups.length <= 1) {
      return chunkWorks(visibleWorks, booksPerRack).map((rackWorks) => ({ label: null as string | null, works: rackWorks }));
    }
    return groups.flatMap((group) =>
      chunkWorks(group.works, booksPerRack).map((rackWorks, i) => ({
        label: i === 0 ? group.label : null,
        works: rackWorks,
      })),
    );
  }, [visibleWorks, booksPerRack, initialSort]);

  const draggedWorkId = drag?.workId ?? null;
  // A book picked up from a different row: dropping it here moves it onto this shelf.
  const isForeignDrag = drag !== null && !works.some((w) => w.id === drag.workId);
  const [dragOverTarget, setDragOverTarget] = useState<{ workId: string; position: 'before' | 'after' } | null>(null);
  const [isDropTarget, setIsDropTarget] = useState(false);
  const dragActive = drag !== null;
  useEffect(() => {
    if (!dragActive) {
      setIsDropTarget(false);
      setDragOverTarget(null);
    }
  }, [dragActive]);

  function handleDragOverBook(workId: string, position: 'before' | 'after') {
    if (draggedWorkId === workId) {
      setDragOverTarget(null);
      return;
    }
    setDragOverTarget({ workId, position });
  }

  function handleDragLeaveBook(workId: string) {
    if (dragOverTarget?.workId === workId) setDragOverTarget(null);
  }

  /** Bring a book from another row onto this shelf, at `index` in its order. */
  async function moveIn(foreign: ShelfDrag, index: number) {
    const moved = await onMoveWork(foreign, shelfId);
    if (!moved) return;
    const currentOrder = orderedWorks.map((w) => w.id).filter((id) => id !== foreign.workId);
    currentOrder.splice(Math.min(index, currentOrder.length), 0, foreign.workId);
    persistOrder(currentOrder);
  }

  function handleDropBook(targetWorkId: string, position: 'before' | 'after') {
    if (drag && isForeignDrag) {
      const at = orderedWorks.findIndex((w) => w.id === targetWorkId);
      const foreign = drag;
      setDragOverTarget(null);
      setIsDropTarget(false);
      onDragEndWork();
      void moveIn(foreign, position === 'before' ? at : at + 1);
      return;
    }
    if (!draggedWorkId || draggedWorkId === targetWorkId) {
      onDragEndWork();
      setDragOverTarget(null);
      return;
    }
    const currentOrder = orderedWorks.map((w) => w.id);
    const fromIndex = currentOrder.indexOf(draggedWorkId);
    const toIndex = currentOrder.indexOf(targetWorkId);
    if (fromIndex === -1 || toIndex === -1) return;

    const newOrder = [...currentOrder];
    newOrder.splice(fromIndex, 1);
    const targetAdjustedIndex = newOrder.indexOf(targetWorkId);
    const insertIndex = position === 'before' ? targetAdjustedIndex : targetAdjustedIndex + 1;
    newOrder.splice(insertIndex, 0, draggedWorkId);

    persistOrder(newOrder);
    onDragEndWork();
    setDragOverTarget(null);
  }

  function handleDropEndZone(rackIndex: number) {
    if (!drag) return;
    if (isForeignDrag) {
      const foreign = drag;
      setIsDropTarget(false);
      onDragEndWork();
      void moveIn(foreign, orderedWorks.length);
      return;
    }
    const currentOrder = orderedWorks.map((w) => w.id);
    const fromIndex = currentOrder.indexOf(drag.workId);
    if (fromIndex === -1) return;

    const rackWorks = racks[rackIndex]?.works ?? [];
    const lastInRack = rackWorks[rackWorks.length - 1];

    const newOrder = [...currentOrder];
    newOrder.splice(fromIndex, 1);
    if (lastInRack && lastInRack.id !== drag.workId) {
      const targetIndex = newOrder.indexOf(lastInRack.id);
      newOrder.splice(targetIndex + 1, 0, drag.workId);
    } else {
      newOrder.push(drag.workId);
    }

    persistOrder(newOrder);
    onDragEndWork();
    setDragOverTarget(null);
  }

  function handleMoveBook(workId: string, direction: 'left' | 'right') {
    const currentOrder = orderedWorks.map((w) => w.id);
    const fromIndex = currentOrder.indexOf(workId);
    const toIndex = fromIndex + (direction === 'left' ? -1 : 1);
    if (fromIndex === -1 || toIndex < 0 || toIndex >= currentOrder.length) return;
    const newOrder = [...currentOrder];
    [newOrder[fromIndex], newOrder[toIndex]] = [newOrder[toIndex]!, newOrder[fromIndex]!];
    persistOrder(newOrder);
  }

  // Hidden only when the status filter or search narrows it to nothing (not when it's simply an
  // empty shelf under "All books" — that still shows, with ShelfRow's own empty-shelf message,
  // so a freshly created shelf doesn't vanish the moment it's made).
  const isFiltered = statusFilter !== 'all' || lowerQuery !== '';
  if (visibleWorks.length === 0 && isFiltered) return null;

  return (
    <section
      id={shelfId ? `shelf-${shelfId}` : 'shelf-unshelved'}
      aria-label={name}
      onDragOver={(e) => {
        if (!isForeignDrag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setIsDropTarget(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDropTarget(false);
      }}
      onDrop={(e) => {
        // Dropped on the plaque or between racks, not on a book or a rack: still lands on this shelf.
        if (!drag || !isForeignDrag) return;
        e.preventDefault();
        handleDropEndZone(Math.max(0, racks.length - 1));
      }}
      className={`flex flex-col gap-3 rounded-lg transition-shadow ${
        isForeignDrag && dragActive ? 'ring-1 ring-wood-400/40' : ''
      } ${isDropTarget ? 'ring-2 ring-wood-200/80 bg-white/5' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 rounded-lg border border-wood-900/30 bg-[#342214]/80 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate pr-1.5 font-display text-lg font-medium italic text-wood-200">{name}</h2>
          {onDeleteShelf && (
            <button
              type="button"
              onClick={onDeleteShelf}
              title="Delete shelf"
              aria-label={`Delete ${name} shelf`}
              className="focus-visible:focus-ring rounded p-1 text-wood-400 hover:bg-black/30 hover:text-wood-200 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="shrink-0 text-xs text-wood-200/85">
            {visibleWorks.length} {visibleWorks.length === 1 ? 'book' : 'books'}
          </span>
        </div>
        {isForeignDrag && dragActive && (
          <span className="shrink-0 text-xs italic text-wood-200/85">Drop here to move it to {name}</span>
        )}
      </div>

      {racks.map((rack, rackIdx) => (
        <ShelfRow
          key={`rack-${rackIdx}`}
          label={rack.label ?? undefined}
          works={rack.works}
          viewMode={viewMode}
          draggedWorkId={draggedWorkId}
          dragOverTarget={dragOverTarget}
          onDragStartBook={(workId) => onDragStartWork({ workId, fromShelfId: shelfId })}
          onDragOverBook={handleDragOverBook}
          onDragLeaveBook={handleDragLeaveBook}
          onDropBook={handleDropBook}
          onDropEndZone={() => handleDropEndZone(rackIdx)}
          onDragEndBook={() => {
            onDragEndWork();
            setDragOverTarget(null);
          }}
          onMoveBook={handleMoveBook}
          orderedWorkIds={orderedWorks.map((w) => w.id)}
          onOpen={onOpen}
          onRemove={onRemove}
          emptyMessage={emptyMessage}
        />
      ))}
    </section>
  );
}
