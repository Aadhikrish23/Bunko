import { Fragment, useState, type ReactNode } from 'react';
import type { Work } from '../../lib/api/types';
import type { ShelfEntry } from '../library/volumes';
import { BookSpine } from './BookSpine';
import { leanFor, partFor } from './lean';
import { useSettle } from './use-settle';
import { Ornament } from './Ornament';

interface ShelfRowProps {
  /** Series or genre names, keyed by the first book of each run. */
  groupStarts?: Record<string, string>;
  works: ShelfEntry<Work>[];
  viewMode?: 'cover' | 'spine';
  draggedWorkId?: string | null;
  dragOverTarget?: { workId: string; position: 'before' | 'after' } | null;
  onDragStartBook?: (workId: string) => void;
  onDragOverBook?: (workId: string, position: 'before' | 'after') => void;
  onDragLeaveBook?: (workId: string) => void;
  onDropBook?: (targetWorkId: string, position: 'before' | 'after') => void;
  onDropEndZone?: () => void;
  onDragEndBook?: () => void;
  onMoveBook: (workId: string, direction: 'left' | 'right') => void;
  orderedWorkIds: string[];
  onOpen: (workId: string) => void;
  onRemove?: (workId: string) => void;
  /** Shown on an empty rack; defaults to the plain shelf wording. */
  emptyMessage?: ReactNode;
  /** Select mode: books are picked, not opened or dragged. */
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (workId: string) => void;
}

// One tier/rack of the bookcase: an optional label plaque,
// a row of upright books standing on a solid wood plank, with a dark
// recessed "shelf back" behind them for depth. Several of these stack
// inside each shelf's section of the one bookcase.
export function ShelfRow({
  groupStarts,
  works,
  viewMode = 'cover',
  draggedWorkId,
  dragOverTarget,
  onDragStartBook,
  onDragOverBook,
  onDragLeaveBook,
  onDropBook,
  onDropEndZone,
  onDragEndBook,
  onMoveBook,
  orderedWorkIds,
  onOpen,
  onRemove,
  emptyMessage = 'No books yet. Drag some here.',
  selecting = false,
  selectedIds,
  onToggleSelect,
}: ShelfRowProps) {
  // Which book is pulled out, so that the others can lean aside for it.
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIndex = works.findIndex((work) => work.id === activeId);
  const overIndex = works.findIndex((work) => work.id === dragOverTarget?.workId);
  const gap = overIndex < 0 ? null : overIndex + (dragOverTarget!.position === 'after' ? 1 : 0);
  const rack = useSettle(works.map((work) => work.id).join());
  return (
    <div className="flex flex-col">
      <div
        ref={rack}
        onDragOver={(e) => {
          if (onDropEndZone) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          if (onDropEndZone) {
            e.preventDefault();
            // The shelf's own section also takes drops (its plaque); this one is handled here.
            e.stopPropagation();
            onDropEndZone();
          }
        }}
        className={`bg-shelf-back relative flex h-[164px] items-end px-3 pb-1.5 ${viewMode === 'cover' ? 'gap-2' : 'gap-0.5'}`}
      >
        {works.length === 0 ? (
          <div className={`ornament-space flex h-full w-full justify-center text-center ${typeof emptyMessage === 'string' ? 'items-center' : 'items-end pb-0.5'}`}>
            <p className="font-display italic text-xs text-wood-200/85">{emptyMessage}</p>
          </div>
        ) : (
          works.map((work, index) => (
            <Fragment key={work.id}>
              {groupStarts?.[work.id] && (
                <p className="max-h-full shrink-0 rotate-180 self-end truncate pb-1 font-display text-[11px] italic text-wood-200 [writing-mode:vertical-rl]">
                  {groupStarts[work.id]}
                </p>
              )}
            <BookSpine
              workId={work.id}
              volumes={work.volumes}
              title={work.title}
              coverImageUrl={work.coverImageUrl}
              spineImageUrl={work.spineImageUrl}
              backImageUrl={work.backImageUrl}
              description={work.description}
              pageCount={work.pageCount}
              authors={work.authors}
              originalLanguage={work.originalLanguage}
              language={work.language}
              partsCount={work.partsCount}
              chaptersCount={work.chaptersCount}
              viewMode={viewMode}
              lean={gap !== null ? partFor(index, gap) : draggedWorkId ? 0 : leanFor(index, activeIndex < 0 ? null : activeIndex)}
              parting={gap !== null}
              onActiveChange={(on) => setActiveId((current) => (on ? work.id : current === work.id ? null : current))}
              isDragging={draggedWorkId === work.id}
              onDragStart={(e) => {
                // Firefox won't start a drag without some data on it.
                e.dataTransfer.setData('text/plain', work.id);
                e.dataTransfer.effectAllowed = 'move';
                onDragStartBook?.(work.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                const rect = e.currentTarget.getBoundingClientRect();
                const position = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                onDragOverBook?.(work.id, position);
              }}
              onDragLeave={(e) => {
                e.stopPropagation();
                onDragLeaveBook?.(work.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDropBook?.(work.id, dragOverTarget?.position ?? 'before');
              }}
              onDragEnd={() => onDragEndBook?.()}
              onMoveLeft={
                orderedWorkIds.indexOf(work.id) > 0 ? () => onMoveBook(work.id, 'left') : undefined
              }
              onMoveRight={
                orderedWorkIds.indexOf(work.id) < orderedWorkIds.length - 1
                  ? () => onMoveBook(work.id, 'right')
                  : undefined
              }
              onOpen={onOpen}
              onRemove={selecting ? undefined : onRemove}
              selecting={selecting}
              selected={selectedIds?.has(work.id) ?? false}
              onToggleSelect={onToggleSelect}
            />
            </Fragment>
          ))
        )}

        {/* Empty shelf trailing drop zone */}
        {works.length > 0 && onDropEndZone && (
          <div
            className="ornament-space relative flex min-w-[8px] flex-1 items-end justify-end self-stretch"
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDropEndZone();
            }}
          >
            <Ornament seed={works[0]!.id} />
          </div>
        )}
      </div>
      <div className="bg-wood-plank relative z-[1] h-[26px] w-full shadow-plank" />
    </div>
  );
}
