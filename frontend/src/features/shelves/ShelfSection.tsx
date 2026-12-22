import { Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ReadingStatus, Work } from '../../lib/api/types';
import { useSaveShelfArrangement, useShelfArrangement } from '../../lib/api/shelves';
import { Modal } from '../../components/ui/Modal';
import { BookCover } from '../library/BookCover';
import { StatusBadge } from '../library/StatusBadge';
import { foldVolumes, volumesOf, type ShelfEntry } from '../library/volumes';
import { RackName } from './RackName';
import { groupWorksForShelf } from './group-works';
import { filterShelfWorks } from './shelf-filter';
import { getShelfOrder, saveShelfOrder, sortWorksByOrder } from './shelf-order';
import type { SortOption } from './shelf-sort';
import { sortWorksForOption } from './shelf-sort';
import { ShelfRow } from './ShelfRow';
import { splitIntoLevels, splitIntoRacks } from './bookcase-layout';
import { Ornament } from './Ornament';
import { shelfBook } from './rack-layout';
import { slotWidth } from './book-geometry';
import { setWidth } from './VolumeSpines';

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
  /** Set when a whole set of volumes is being dragged. */
  volumeIds?: string[];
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
  /** The width books have on one board. */
  levelWidth: number;
  /** How many boards tall a rack can be on this screen. */
  maxBoards: number;
  /** The fewest boards a rack is drawn with. */
  minBoards: number;
  /** Which of this shelf's racks are on the page being shown: from, and up to but not including. */
  from: number;
  to: number;
  /** How many racks this shelf fills, so the page can count its pages. */
  onRacks: (shelfKey: string, count: number) => void;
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
  onRenameShelf?: (name: string) => Promise<unknown>;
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
  levelWidth,
  from,
  to,
  maxBoards,
  minBoards,
  onRacks,
  sortSignal,
  initialSort,
  drag,
  onDragStartWork,
  onDragEndWork,
  onMoveWork,
  onOpen,
  onRemove,
  onDeleteShelf,
  onRenameShelf,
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
  // The set whose volumes are being picked from.
  const [openSet, setOpenSet] = useState<ShelfEntry<Work> | null>(null);

  const lowerQuery = query.trim().toLowerCase();
  const visibleWorks = useMemo(
    () => filterShelfWorks(orderedWorks, name, statusFilter, query),
    [orderedWorks, name, statusFilter, query],
  );

  // One rack per shelf. With an arrangement picked the books stand in that order; with none they are
  // grouped by series and genre, each run named beside its first book.
  // A work in volumes stands as one book.
  const entries = useMemo(() => foldVolumes(visibleWorks), [visibleWorks]);
  const { rack, groupStarts } = useMemo(() => {
    const groups = initialSort ? [] : groupWorksForShelf(entries);
    if (groups.length <= 1) return { rack: entries, groupStarts: {} as Record<string, string> };
    return {
      rack: groups.flatMap((group) => group.works),
      groupStarts: Object.fromEntries(groups.map((group) => [group.works[0]!.id, group.label])),
    };
  }, [entries, initialSort]);

  // Books that do not fit one board carry on to the next. A spine photo can make a book as thick
  // as they come, so those are given the most room.
  const levels = useMemo(
    () =>
      splitIntoLevels(
        rack,
        (work) => {
          const book = shelfBook(work, viewMode);
          const room = work.spineImageUrl ? slotWidth(book.width, 64, book.angle) : book.slot;
          return room + setWidth(work.volumes?.length ?? 0, viewMode) + (groupStarts[work.id] ? 20 : 0);
        },
        levelWidth,
        viewMode === 'cover' ? 8 : 2,
      ),
    [rack, groupStarts, viewMode, levelWidth],
  );
  const shown = visibleWorks.length > 0 || (statusFilter === 'all' && lowerQuery === '');
  const racks = splitIntoRacks(levels, maxBoards, minBoards);
  const rackCount = shown ? racks.length : 0;
  useLayoutEffect(() => onRacks(tabKey, rackCount), [onRacks, tabKey, rackCount]);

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
    // The other volumes of a set go with the one that was dragged.
    for (const id of foreign.volumeIds ?? []) {
      if (id !== foreign.workId) await onMoveWork({ ...foreign, workId: id }, shelfId);
    }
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

  function handleDropEndZone(level = levels.length - 1) {
    if (!drag) return;
    if (isForeignDrag) {
      const foreign = drag;
      setIsDropTarget(false);
      onDragEndWork();
      const last = levels[level]?.[levels[level]!.length - 1];
      void moveIn(foreign, last ? orderedWorks.findIndex((w) => w.id === last.id) + 1 : orderedWorks.length);
      return;
    }
    const currentOrder = orderedWorks.map((w) => w.id);
    const fromIndex = currentOrder.indexOf(drag.workId);
    if (fromIndex === -1) return;

    const onBoard = levels[level] ?? [];
    const lastInRack = onBoard[onBoard.length - 1];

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
  // empty shelf under "All books" — that still shows, with its own empty-shelf message, so a
  // freshly created shelf doesn't vanish the moment it's made).
  if (!shown) return null;

  const firstBoard = (index: number) => (index === 0 ? 0 : index * maxBoards);
  const count = `${visibleWorks.length} ${visibleWorks.length === 1 ? 'book' : 'books'}`;
  return (
    <>
      {racks.map((boards, index) => (
        <section
          key={index}
          id={index ? undefined : shelfId ? `shelf-${shelfId}` : 'shelf-unshelved'}
          aria-label={index ? `${name}, continued` : name}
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
            // Dropped on the label, not on a book or a board: still lands on this shelf.
            if (!drag || !isForeignDrag) return;
            e.preventDefault();
            handleDropEndZone(firstBoard(index) + boards.length - 1);
          }}
          className={`bookcase bg-wood-frame shelf-settle min-w-0 flex-col ${index >= from && index < to ? 'flex' : 'hidden'} ${
            isDropTarget ? 'ring-2 ring-wood-200/80' : ''
          }`}
        >
          {/* The rack's name board. */}
          <div className="flex h-[30px] min-w-0 items-center justify-center gap-2 px-2">
            {index === 0 ? (
              <RackName name={name} onRename={onRenameShelf} />
            ) : (
              <span aria-hidden="true" className="truncate font-display text-xs italic text-cream/85">
                {name}, continued
              </span>
            )}
            {index === 0 && <span className="shrink-0 text-[11px] text-cream/90">{count}</span>}
            {index === 0 && onDeleteShelf && (
              <button
                type="button"
                onClick={onDeleteShelf}
                title="Delete shelf"
                aria-label={`Delete ${name} shelf`}
                className="focus-visible:focus-ring rounded p-0.5 text-cream/70 hover:bg-black/30 hover:text-cream max-md:p-2"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
          {boards.map((level, board) => (
          <ShelfRow
            key={board}
            groupStarts={groupStarts}
            works={level}
            viewMode={viewMode}
            draggedWorkId={draggedWorkId}
            dragOverTarget={dragOverTarget}
            onDragStartBook={(workId) => onDragStartWork({ workId, fromShelfId: shelfId, volumeIds: rack.find((w) => w.id === workId)?.volumeIds })}
            onDragOverBook={handleDragOverBook}
            onDragLeaveBook={handleDragLeaveBook}
            onDropBook={handleDropBook}
            onDropEndZone={() => handleDropEndZone(firstBoard(index) + board)}
            onDragEndBook={() => {
              onDragEndWork();
              setDragOverTarget(null);
            }}
            onMoveBook={handleMoveBook}
            orderedWorkIds={orderedWorks.map((w) => w.id)}
            onOpen={(workId) => {
              const set = rack.find((w) => w.id === workId && w.volumeIds);
              if (set) setOpenSet(set);
              else onOpen(workId);
            }}
            onRemove={onRemove}
            emptyMessage={index === 0 && board === 0 ? emptyMessage : <Ornament seed={`${name}-${index}-${board}`} />}
          />
          ))}
        </section>
      ))}
      {openSet && (
        <Modal title={openSet.title} onClose={() => setOpenSet(null)}>
          <ul className="flex flex-col divide-y divide-paper-200">
            {volumesOf(works, openSet.title).map((volume) => (
              <li key={volume.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpenSet(null);
                    onOpen(volume.id);
                  }}
                  className="focus-visible:focus-ring flex w-full items-center gap-3 py-2 text-left"
                >
                  <span className="w-10 flex-shrink-0">
                    <BookCover title={volume.title} coverImageUrl={volume.coverImageUrl} workId={volume.id} />
                  </span>
                  <span className="flex-1 text-sm text-paper-900">Volume {volume.seriesPosition ?? '?'}</span>
                  <StatusBadge status={volume.status} />
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
