import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReadingStatus, Work } from '../../lib/api/types';
import { useSaveShelfArrangement, useShelfArrangement } from '../../lib/api/shelves';
import { groupWorksForShelf } from './group-works';
import { chunkWorks, computeBooksPerRack } from './rack-layout';
import { getShelfOrder, saveShelfOrder, sortWorksByOrder } from './shelf-order';
import type { SortOption } from './shelf-sort';
import { sortWorksForOption } from './shelf-sort';
import { ShelfRow } from './ShelfRow';

export interface SortSignal {
  option: SortOption;
  nonce: number;
}

interface ShelfSectionProps {
  /** null for the synthetic "Unshelved" row — not a real Shelf, so it has no id, add/delete. */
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
  onOpen: (workId: string) => void;
  onRemove?: (workId: string) => void;
  onAddBooks?: () => void;
  onDeleteShelf?: () => void;
}

// One shelf's own bookcase cabinet (T-116) — every shelf renders one of
// these, always, rather than switching between them. Drag-reorder, sort,
// and the page-level status/search filters all apply within this one
// shelf's own books; moving a book *between* shelves goes through
// ShelfAssignmentPanel/AddToShelfDialog's move-confirm flow (T-115), not
// cross-row drag.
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
  onOpen,
  onRemove,
  onAddBooks,
  onDeleteShelf,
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
    persistOrder(sortWorksForOption(works, sortSignal.option).map((w) => w.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortSignal]);

  const orderedWorks = useMemo(() => sortWorksByOrder(works, order), [works, order]);

  const lowerQuery = query.trim().toLowerCase();
  const visibleWorks = useMemo(() => {
    let result = orderedWorks;
    if (statusFilter !== 'all') result = result.filter((w) => w.status === statusFilter);
    if (lowerQuery) {
      result = result.filter(
        (w) => w.title.toLowerCase().includes(lowerQuery) || w.authors.some((a) => a.toLowerCase().includes(lowerQuery)),
      );
    }
    return result;
  }, [orderedWorks, statusFilter, lowerQuery]);

  const booksPerRack = useMemo(
    () => computeBooksPerRack(cabinetWidth, viewMode, isWideViewport),
    [cabinetWidth, viewMode, isWideViewport],
  );
  const racks = useMemo(() => {
    const groups = groupWorksForShelf(visibleWorks);
    if (groups.length <= 1) {
      return chunkWorks(visibleWorks, booksPerRack).map((rackWorks) => ({ label: null as string | null, works: rackWorks }));
    }
    return groups.flatMap((group) =>
      chunkWorks(group.works, booksPerRack).map((rackWorks, i) => ({
        label: i === 0 ? group.label : null,
        works: rackWorks,
      })),
    );
  }, [visibleWorks, booksPerRack]);

  const [draggedWorkId, setDraggedWorkId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{ workId: string; position: 'before' | 'after' } | null>(null);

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

  function handleDropBook(targetWorkId: string, position: 'before' | 'after') {
    if (!draggedWorkId || draggedWorkId === targetWorkId) {
      setDraggedWorkId(null);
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
    setDraggedWorkId(null);
    setDragOverTarget(null);
  }

  function handleDropEndZone(rackIndex: number) {
    if (!draggedWorkId) return;
    const currentOrder = orderedWorks.map((w) => w.id);
    const fromIndex = currentOrder.indexOf(draggedWorkId);
    if (fromIndex === -1) return;

    const rackWorks = racks[rackIndex]?.works ?? [];
    const lastInRack = rackWorks[rackWorks.length - 1];

    const newOrder = [...currentOrder];
    newOrder.splice(fromIndex, 1);
    if (lastInRack && lastInRack.id !== draggedWorkId) {
      const targetIndex = newOrder.indexOf(lastInRack.id);
      newOrder.splice(targetIndex + 1, 0, draggedWorkId);
    } else {
      newOrder.push(draggedWorkId);
    }

    persistOrder(newOrder);
    setDraggedWorkId(null);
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
    <div className="bg-wood-frame flex flex-col gap-5 rounded-xl border border-wood-900/40 p-4 shadow-card">
      <div className="flex flex-col gap-3 rounded-lg border border-wood-900/30 bg-[#342214]/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-lg font-medium italic text-wood-200">{name}</h2>
          {onDeleteShelf && (
            <button
              type="button"
              onClick={onDeleteShelf}
              title="Delete shelf"
              className="focus-visible:focus-ring rounded p-1 text-wood-400 hover:bg-black/30 hover:text-wood-200 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="text-xs text-wood-200/85">
            {visibleWorks.length} {visibleWorks.length === 1 ? 'book' : 'books'}
          </span>
        </div>
        {onAddBooks && (
          <button
            type="button"
            onClick={onAddBooks}
            className="focus-visible:focus-ring inline-flex items-center gap-1.5 self-start rounded-md border border-wood-400/60 px-2.5 py-1 text-xs font-medium text-paper-100 hover:bg-white/10 sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Search book
          </button>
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
          onDragStartBook={setDraggedWorkId}
          onDragOverBook={handleDragOverBook}
          onDragLeaveBook={handleDragLeaveBook}
          onDropBook={handleDropBook}
          onDropEndZone={() => handleDropEndZone(rackIdx)}
          onDragEndBook={() => {
            setDraggedWorkId(null);
            setDragOverTarget(null);
          }}
          onMoveBook={handleMoveBook}
          orderedWorkIds={orderedWorks.map((w) => w.id)}
          onOpen={onOpen}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}
